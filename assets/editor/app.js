import { FilmEngine, outputSize, cropOf } from './engine.js';
import {
  STOCKS, STOCK_BY_ID, FAMILIES, BW_FILTERS, STOCK_LINKED,
  defaultParams, stockDefaults, paramsFromRecipe,
} from './stocks.js';
import { decode, decodeRaw, kindOf, fit, autoExposure } from './decode.js';
import { localThumbnail } from './localthumb.js';
import { FRAMES, frameMargins, drawFrame, composeInto, STAMP_STYLES, STAMP_FORMATS } from './frame.js';
import { Project, isVideo } from './video.js';
import { Timeline } from './timeline.js';
import { makeCube, LUT_INPUTS } from './lut.js';
import { ERAS, suggest } from './suggest.js';
import { INFO, infoButton, attachInfo } from './info.js';
import { FONTS, POSITIONS, newTitle, loadFonts } from './titles.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const IN_APP = qs.get('app') === '1';
const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };

const state = {
  host: null,           // server info, or null when opened without the app
  dir: '',
  entries: [],          // current library folder
  photo: null,          // { name, path, bytes, kind, decoded, refH, meta, full }
  video: null,          // Project (clips on a timeline) when a video is open
  timeline: null,
  src: null, thumbSrc: null,
  params: defaultParams(),
  compare: false,       // hold-to-compare
  split: null,          // 0..1 when the before/after split is on
  cropMode: false,
  zoom: null,           // { cx, cy } in full-resolution output pixels when 1:1 is on
  history: { stack: [], index: -1 },
  select: { on: false, paths: new Set() },   // ids: server path, or local:… key
  source: 'host',       // library shows 'host' (the phone's folder) or 'local' (files picked here)
  local: null,          // { rootName, kind: 'folder'|'files', files: [{ rel, file }] }
  recipes: [],
  presets: [],
};

let engine;
try {
  engine = new FilmEngine(document.createElement('canvas'));
} catch (e) {
  document.body.innerHTML = `<p style="padding:24px">${e.message}</p>`;
  throw e;
}
const view = $('view');

// ---------------------------------------------------------------- helpers
function toast(msg, error = false, ms = 3200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('error', error);
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}
let busyTimer;
function busy(text, { clock = false } = {}) {
  clearInterval(busyTimer);
  $('busy').hidden = !text;
  $('busyText').textContent = text || '';
  if (text && clock) {
    const t0 = performance.now();
    busyTimer = setInterval(() => {
      $('busyText').textContent = `${text}  ${fmtTime((performance.now() - t0) / 1000)}`;
    }, 500);
  }
}
async function api(path, opts) {
  const res = await fetch('api/' + path, opts);
  if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => '')}`.trim());
  return res;
}
function store(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
    localStorage.setItem(key, JSON.stringify(value));
  } catch { return null; }
  return null;
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- rendering
let renderQueued = false;
function requestRender() {
  if (renderQueued || (!state.src && !state.video)) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    drawView();
  });
}

function frameOpts(p = state.params) {
  const s = STOCK_BY_ID[p.stock];
  return {
    family: s.family, bw: !!s.bw, iso: s.iso || '', seed: engine.seed, frameNo: 1 + (engine.seed % 35),
    dust: p.dust || 0, dateStamp: !!p.dateStamp, date: state.photo?.date, variation: p.variation || 0,
    stampStyle: p.stampStyle, stampFormat: p.stampFormat, stampColour: p.stampColour,
  };
}

// The look without film: same exposure, crop and straightening.
function neutralOf(p) {
  return {
    ...defaultParams('neutral'), exposure: p.exposure, crop: p.crop, angle: p.angle,
    grain: 0, halation: 0, bloom: 0, frame: 'none', dust: 0, dateStamp: false,
  };
}

function viewParams() {
  if (state.compare) return neutralOf(state.params);
  if (state.cropMode) return { ...state.params, crop: FULL_CROP, frame: 'none', dust: 0, dateStamp: false, vignette: 0, leak: 0 };
  return state.params;
}

function drawView() {
  if (state.video) { state.video.renderPreview(state.params); return; }
  if (!state.src) return;
  if (state.zoom) { drawZoom(); return; }
  const p = viewParams();
  const canvas = engine.render(state.src, p, state.photo.refH);
  const { m } = composeInto(view, canvas, p.frame, frameOpts(p));
  if (state.split != null && !state.compare && !state.cropMode) {
    // Left of the line: the same photo without film.
    const before = engine.render(state.src, neutralOf(p), state.photo.refH);
    const sx = Math.round(before.width * state.split);
    if (sx > 0) view.getContext('2d').drawImage(before, 0, 0, sx, before.height, m.l, m.t, sx, before.height);
    // Restore the engine canvas for anything else that reads it.
    engine.render(state.src, p, state.photo.refH);
  }
  placeOverlays(m);
}

// Where the image sits on screen, for the crop box and split line.
function imageRect(m) {
  const vr = view.getBoundingClientRect();
  const sr = $('stage').getBoundingClientRect();
  const k = vr.width / view.width;
  return {
    left: vr.left - sr.left + m.l * k, top: vr.top - sr.top + m.t * k,
    width: (view.width - m.l - m.r) * k, height: (view.height - m.t - m.b) * k,
  };
}

let lastMargins = { l: 0, t: 0, r: 0, b: 0 };
function placeOverlays(m = lastMargins) {
  lastMargins = m;
  const r = imageRect(m);
  const box = $('cropBox');
  box.hidden = !state.cropMode;
  if (state.cropMode) {
    const c = cropOf(state.params);
    Object.assign(box.style, {
      left: `${r.left + c.x * r.width}px`, top: `${r.top + c.y * r.height}px`,
      width: `${c.w * r.width}px`, height: `${c.h * r.height}px`,
    });
  }
  const line = $('splitLine');
  line.hidden = state.split == null || state.cropMode;
  if (!line.hidden) {
    Object.assign(line.style, {
      left: `${r.left + state.split * r.width - 1}px`, top: `${r.top}px`, height: `${r.height}px`,
    });
  }
}

let thumbTimer;
function scheduleThumbs(delay = 300) {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(renderThumbs, delay);
}
async function renderThumbs() {
  if (!state.thumbSrc) return;
  for (const s of STOCKS) {
    const c = document.querySelector(`.stock[data-id="${s.id}"] canvas`);
    if (!c) continue;
    const p = { ...state.params, stock: s.id, ...stockDefaults(s.id), frame: 'none', bwFilter: 'none', leak: 0 };
    const img = engine.renderToImageData(state.thumbSrc, p, state.photo.refH);
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
  }
  requestRender();
}

// ---------------------------------------------------------------- history
function pushHistory() {
  const h = state.history;
  const snap = JSON.stringify(state.params);
  if (h.stack[h.index] === snap) return;
  h.stack = h.stack.slice(0, h.index + 1);
  h.stack.push(snap);
  if (h.stack.length > 100) h.stack.shift();
  h.index = h.stack.length - 1;
  syncHistoryButtons();
}
function resetHistory() {
  state.history = { stack: [JSON.stringify(state.params)], index: 0 };
  syncHistoryButtons();
}
function syncHistoryButtons() {
  const h = state.history;
  $('btnUndo').disabled = h.index <= 0;
  $('btnRedo').disabled = h.index >= h.stack.length - 1;
}
function stepHistory(d) {
  const h = state.history;
  const i = h.index + d;
  if (i < 0 || i >= h.stack.length) return;
  h.index = i;
  state.params = { ...defaultParams(), ...JSON.parse(h.stack[i]) };
  syncAll(); requestRender(); scheduleThumbs(); saveEdit();
  syncHistoryButtons();
}
$('btnUndo').addEventListener('click', () => stepHistory(-1));
$('btnRedo').addEventListener('click', () => stepHistory(1));

// A finished change: record it, save it.
function commit() {
  pushHistory();
  saveEdit();
}

// ---------------------------------------------------------------- controls
const SLIDERS = {
  light: [
    { key: 'exposure', label: 'Exposure', min: -3, max: 3, step: 0.05, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV` },
    { key: 'temp', label: 'Warmth', min: -1, max: 1, step: 0.01, fmt: pct },
    { key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.01, fmt: pct },
    { key: 'contrast', label: 'Contrast', min: -1, max: 1, step: 0.01, fmt: pct },
    { key: 'highlights', label: 'Highlights', min: -2, max: 4, step: 0.5, fmt: (v) => (v > 0 ? '+' : '') + v },
    { key: 'shadows', label: 'Shadows', min: -2, max: 4, step: 0.5, fmt: (v) => (v > 0 ? '+' : '') + v },
    { key: 'saturation', label: 'Saturation', min: -1, max: 1, step: 0.01, fmt: pct },
    { key: 'fade', label: 'Fade', min: 0, max: 1, step: 0.01, fmt: pct0 },
  ],
  detail: [
    { key: 'sharpen', label: 'Sharpness', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'clarity', label: 'Clarity', min: -1, max: 1, step: 0.01, fmt: pct },
    { key: 'soften', label: 'Lens softness', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'denoise', label: 'Noise reduction', min: 0, max: 1, step: 0.01, fmt: pct0 },
  ],
  grain: [
    { key: 'grain', label: 'Amount', min: 0, max: 2, step: 0.01, fmt: pct0 },
    { key: 'grainSize', label: 'Size', min: 0.5, max: 2.5, step: 0.01, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'grainColour', label: 'Colour grain', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'grainRough', label: 'Roughness', min: -0.5, max: 0.5, step: 0.01, fmt: pct },
    { key: 'shadowGrain', label: 'Shadow grain', min: 0, max: 2, step: 0.01, fmt: pct0 },
    { key: 'mud', label: 'Thin shadows', min: 0, max: 1, step: 0.01, fmt: pct0 },
  ],
  glow: [
    { key: 'halation', label: 'Halation', min: 0, max: 1.5, step: 0.01, fmt: pct0 },
    { key: 'bloom', label: 'Bloom', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'glowThreshold', label: 'Threshold', min: -2, max: 2, step: 0.05, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} EV` },
  ],
  leak: [
    { key: 'leak', label: 'Amount', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'leakPos', label: 'Position', min: 0, max: 1, step: 0.005, fmt: (v) => ['Top', 'Right', 'Bottom', 'Left'][Math.min(3, Math.floor(v * 4))] },
    { key: 'leakSize', label: 'Size', min: 0, max: 1, step: 0.01, fmt: pct0 },
  ],
  crop: [
    { key: 'angle', label: 'Straighten', min: -15, max: 15, step: 0.1, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}°` },
  ],
  frame: [
    { key: 'vignette', label: 'Vignette', min: -0.6, max: 1.2, step: 0.01, fmt: pct },
    { key: 'dust', label: 'Dust', min: 0, max: 1, step: 0.01, fmt: pct0 },
  ],
};
function pct(v) { return `${v > 0 ? '+' : ''}${Math.round(v * 100)}`; }
function pct0(v) { return `${Math.round(v * 100)}`; }

function defaultFor(key) {
  if (STOCK_LINKED.includes(key)) return stockDefaults(state.params.stock)[key];
  return defaultParams()[key];
}

function buildSliders() {
  for (const [group, list] of Object.entries(SLIDERS)) {
    const host = $(group + 'Sliders');
    host.innerHTML = '';
    for (const s of list) {
      const el = document.createElement('div');
      el.className = 'slider';
      el.dataset.key = s.key;
      el.innerHTML = `<div class="top"><span title="Double-click to reset">${s.label}</span><span class="val"></span></div>
        <input type="range" min="${s.min}" max="${s.max}" step="${s.step}" aria-label="${s.label}">`;
      if (INFO[s.key]) el.querySelector('.top span').after(infoButton(s.key));
      const input = el.querySelector('input');
      input.addEventListener('input', () => setParam(s.key, parseFloat(input.value)));
      input.addEventListener('change', () => { scheduleThumbs(); commit(); });
      el.querySelector('.top span').addEventListener('dblclick', () => {
        setParam(s.key, defaultFor(s.key), true);
        scheduleThumbs(); commit();
      });
      host.appendChild(el);
    }
  }
}

function setParam(key, value, untouch = false) {
  state.params[key] = value;
  const t = new Set(state.params.touched || []);
  if (STOCK_LINKED.includes(key)) untouch ? t.delete(key) : t.add(key);
  state.params.touched = [...t];
  if (key === 'angle') refitCropForAngle();
  syncSlider(key);
  requestRender();
}

function syncSlider(key) {
  const el = document.querySelector(`.slider[data-key="${key}"]`);
  if (!el) return;
  const def = Object.values(SLIDERS).flat().find((s) => s.key === key);
  const v = state.params[key] ?? defaultFor(key);
  el.querySelector('input').value = v;
  el.querySelector('.val').textContent = def.fmt(v);
  el.classList.toggle('changed', Math.abs(v - defaultFor(key)) > 1e-6);
}

function pressed(selector, id) {
  document.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
}

function syncAll() {
  for (const s of Object.values(SLIDERS).flat()) syncSlider(s.key);
  pressed('.stock', state.params.stock);
  const st = STOCK_BY_ID[state.params.stock];
  $('stockDesc').textContent = st ? st.desc : '';
  $('bwGroup').hidden = !st?.bw;
  pressed('#bwFilters button', state.params.bwFilter);
  pressed('#frameList button', state.params.frame);
  pressed('#leakColours button', state.params.leakColour);
  pressed('#aspectList button', aspectKey(state.params.aspect));
  $('dateStamp').checked = !!state.params.dateStamp;
  $('stampOptions').hidden = !state.params.dateStamp;
  pressed('#stampStyle button', state.params.stampStyle || 'led');
  pressed('#stampFormat button', state.params.stampFormat || 'ymd');
  pressed('#stampColour button', state.params.stampColour || 'orange');
  pressed('#eraList button', currentEra());
  syncVideoControls();
  syncToggles();
}

function segButtons(host, items, onPick) {
  host.innerHTML = '';
  for (const [id, label] of items) {
    const b = document.createElement('button');
    b.dataset.id = id;
    b.textContent = label;
    b.addEventListener('click', () => onPick(id));
    host.appendChild(b);
  }
}

function buildStocks() {
  const host = $('stockList');
  host.innerHTML = '';
  for (const fam of FAMILIES) {
    const sec = document.createElement('div');
    sec.className = 'family';
    sec.innerHTML = `<h3>${fam}</h3><div class="stocks"></div>`;
    if (fam === FAMILIES[0]) sec.querySelector('h3').appendChild(infoButton('stocks'));
    const grid = sec.querySelector('.stocks');
    for (const s of STOCKS.filter((x) => x.family === fam && x.id !== 'neutral')) {
      const b = document.createElement('button');
      b.className = 'stock';
      b.dataset.id = s.id;
      b.title = s.desc;
      b.innerHTML = `<canvas width="3" height="2"></canvas><span class="label">${s.name}<span class="iso">${s.iso ? 'ISO ' + s.iso : 'In-camera'}</span></span>`;
      b.addEventListener('click', () => chooseStock(s.id));
      grid.appendChild(b);
    }
    host.appendChild(sec);
  }
  const desc = document.createElement('p');
  desc.className = 'stock-desc';
  desc.id = 'stockDesc';
  host.prepend(desc);

  segButtons($('bwFilters'), Object.keys(BW_FILTERS).map((id) => [id, id === 'none' ? 'None' : id[0].toUpperCase() + id.slice(1)]),
    (id) => { state.params.bwFilter = id; syncAll(); requestRender(); commit(); });
  segButtons($('frameList'), FRAMES.map((f) => [f.id, f.label]),
    (id) => { state.params.frame = id; syncAll(); requestRender(); commit(); });
  segButtons($('leakColours'), [['amber', 'Amber'], ['red', 'Red'], ['magenta', 'Magenta'], ['gold', 'Gold']],
    (id) => {
      state.params.leakColour = id;
      if (!state.params.leak) state.params.leak = 0.5;
      syncAll(); requestRender(); commit();
    });
  segButtons($('aspectList'), ASPECTS.map(([id, label]) => [id, label]), (id) => setAspect(id));
  $('dateStamp').addEventListener('change', (e) => { state.params.dateStamp = e.target.checked; syncAll(); requestRender(); commit(); });
  const stampSeg = (id, items, key) => segButtons($(id), items, (v) => { state.params[key] = v; syncAll(); requestRender(); commit(); });
  stampSeg('stampStyle', STAMP_STYLES, 'stampStyle');
  stampSeg('stampFormat', STAMP_FORMATS, 'stampFormat');
  stampSeg('stampColour', [['orange', 'Orange'], ['red', 'Red'], ['yellow', 'Yellow']], 'stampColour');
  $('btnShuffle').addEventListener('click', () => {
    state.params.variation = (state.params.variation || 0) + 1;
    requestRender(); commit();
  });
}

function chooseStock(id) {
  const p = state.params;
  p.stock = id;
  const d = stockDefaults(id);
  for (const k of STOCK_LINKED) if (!(p.touched || []).includes(k)) p[k] = d[k];
  syncAll();
  requestRender();
  commit();
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll('.tabs button').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
    const crop = b.dataset.tab === 'crop';
    if (crop !== state.cropMode) {
      state.cropMode = crop;
      if (crop && state.zoom) setZoom(false);
      requestRender();
    }
  });
});

// ---------------------------------------------------------------- crop & straighten
const ASPECTS = [
  ['free', 'Free'], ['original', 'Original'], ['3:2', '3:2'], ['4:5', '4:5'],
  ['1:1', '1:1'], ['16:9', '16:9'], ['1.85:1', 'Cinema 1.85'], ['2.39:1', 'Scope 2.39'], ['65:24', 'XPan 65:24'],
];
// Stored as e.g. "3:2" or "2:3" (portrait); the buttons show the landscape name.
function aspectKey(a) {
  if (!a || a === 'free' || a === 'original') return a || 'free';
  const [w, h] = a.split(':');
  for (const k of [`${w}:${h}`, `${h}:${w}`]) if (ASPECTS.some(([id]) => id === k)) return k;
  return 'free';
}
// Aspect (width / height) in pixels, or null for free.
function aspectValue(a) {
  if (!a || a === 'free') return null;
  const S = srcSize();
  if (a === 'original') return S[0] / S[1];
  const [w, h] = a.split(':').map(Number);
  return w / h;
}
function srcSize() {
  return state.src ? [state.src.width, state.src.height] : [3, 2];
}

// Does a crop (fractions) stay inside the photo once straightened?
function cropFits(c, angle) {
  const S = srcSize();
  const a = (angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const cx = S[0] / 2, cy = S[1] / 2;
  const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]];
  for (const [fx, fy] of pts) {
    const dx = fx * S[0] - cx, dy = fy * S[1] - cy;
    const px = cx + cos * dx + sin * dy, py = cy - sin * dx + cos * dy;
    if (px < -0.5 || py < -0.5 || px > S[0] + 0.5 || py > S[1] + 0.5) return false;
  }
  return c.x >= -1e-6 && c.y >= -1e-6 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6;
}

// Largest crop with pixel aspect `ar` centred at (cx, cy) (fractions) that fits.
function maxCrop(ar, cx, cy, angle) {
  const S = srcSize();
  let wpx, hpx;
  if (ar == null) { wpx = S[0]; hpx = S[1]; } else if (ar >= S[0] / S[1]) { wpx = S[0]; hpx = S[0] / ar; } else { hpx = S[1]; wpx = S[1] * ar; }
  const make = (k) => {
    const w = (wpx * k) / S[0], h = (hpx * k) / S[1];
    return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
  };
  let lo = 0.02, hi = 1;
  if (cropFits(make(1), angle)) return make(1);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (cropFits(make(mid), angle)) lo = mid; else hi = mid;
  }
  return make(lo);
}

function currentAspectPx(c) {
  const S = srcSize();
  return aspectValue(state.params.aspect) ?? (c.w * S[0]) / (c.h * S[1]);
}

function refitCropForAngle() {
  const c = cropOf(state.params);
  const ar = currentAspectPx(c);
  // Re-maximise around the current centre so straightening back to 0° restores the frame.
  state.params.crop = maxCrop(ar, c.x + c.w / 2, c.y + c.h / 2, state.params.angle || 0);
}

function setAspect(id) {
  const S = srcSize();
  let a = id;
  if (id !== 'free' && id !== 'original') {
    const [w, h] = id.split(':').map(Number);
    // Follow the photo's orientation by default.
    a = (S[0] >= S[1]) === (w >= h) ? `${w}:${h}` : `${h}:${w}`;
  }
  state.params.aspect = a;
  const c = cropOf(state.params);
  state.params.crop = maxCrop(aspectValue(a), c.x + c.w / 2, c.y + c.h / 2, state.params.angle || 0);
  syncAll(); requestRender(); commit();
}
$('btnFlipAspect').addEventListener('click', () => {
  const a = state.params.aspect;
  let next;
  if (!a || a === 'free' || a === 'original') {
    const c = cropOf(state.params), S = srcSize();
    const ar = (c.h * S[1]) / (c.w * S[0]);
    state.params.aspect = 'free';
    state.params.crop = maxCrop(ar, c.x + c.w / 2, c.y + c.h / 2, state.params.angle || 0);
    syncAll(); requestRender(); commit();
    return;
  }
  const [w, h] = a.split(':');
  next = `${h}:${w}`;
  state.params.aspect = next;
  const c = cropOf(state.params);
  state.params.crop = maxCrop(aspectValue(next), c.x + c.w / 2, c.y + c.h / 2, state.params.angle || 0);
  syncAll(); requestRender(); commit();
});
$('btnResetCrop').addEventListener('click', () => {
  state.params.crop = { ...FULL_CROP };
  state.params.angle = 0;
  state.params.aspect = 'free';
  syncAll(); requestRender(); commit();
});

// Dragging the crop box.
(() => {
  const box = $('cropBox');
  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    drag = { handle: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, crop: { ...cropOf(state.params) }, rect: imageRect(lastMargins) };
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / drag.rect.width, dy = (e.clientY - drag.y) / drag.rect.height;
    const c0 = drag.crop, angle = state.params.angle || 0;
    let c;
    if (drag.handle === 'move') {
      c = { ...c0, x: clamp(c0.x + dx, 0, 1 - c0.w), y: clamp(c0.y + dy, 0, 1 - c0.h) };
      if (!cropFits(c, angle)) return;
    } else {
      // Resize from a corner, keeping the opposite corner fixed.
      const left = drag.handle.includes('w'), top = drag.handle.includes('n');
      const ax = left ? c0.x + c0.w : c0.x, ay = top ? c0.y + c0.h : c0.y;
      let w = Math.max(0.05, c0.w + (left ? -dx : dx));
      let h = Math.max(0.05, c0.h + (top ? -dy : dy));
      const ar = aspectValue(state.params.aspect);
      const S = srcSize();
      if (ar != null) h = (w * S[0]) / ar / S[1];
      const make = (k) => {
        const ww = w * k, hh = h * k;
        return { x: left ? ax - ww : ax, y: top ? ay - hh : ay, w: ww, h: hh };
      };
      c = make(1);
      if (!cropFits(c, angle)) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (cropFits(make(mid), angle)) lo = mid; else hi = mid; }
        c = make(lo);
        if (c.w < 0.05) return;
      }
    }
    state.params.crop = c;
    placeOverlays();
  });
  const end = () => { if (drag) { drag = null; requestRender(); commit(); } };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
})();

// ---------------------------------------------------------------- suggested look
function currentEra() {
  return state.params.era || store('filmlab:era') || 'today';
}
function applySuggestion(eraId, { quiet = false } = {}) {
  if (state.video) {
    suggestForVideo(state.video, eraId);
    if (!quiet) { syncAll(); requestRender(); state.timeline?.render(); commit(); }
    return;
  }
  const ph = state.photo;
  if (!ph?.small) return;
  // RAW files: start from a gentle auto exposure, so night shots stay dark.
  const baseExposure = ph.kind === 'raw'
    ? Math.max(-1, Math.min(1, autoExposure(ph.previewImg, engine.baseline) * 0.6))
    : 0;
  const keep = pick(state.params, ['crop', 'angle', 'aspect', 'variation']);
  const res = suggest(ph.small, eraId, {
    baseline: ph.kind === 'raw' ? engine.baseline : 0, baseExposure, keep, seed: engine.seed,
  });
  state.params = res.params;
  $('suggestReason').textContent = res.reason;
  if (!quiet) { syncAll(); requestRender(); scheduleThumbs(); commit(); }
}
// Effects as switches, all off by default. 'amount' switches get a strength slider once on.
const MOTION = [
  { key: 'aged', group: 'fx', label: 'Aged negative', hint: 'yellowed base and faded dyes, as after decades in a can', on: 0.5 },
  { key: 'falloff', group: 'fx', label: 'Edge falloff', hint: 'softer, darker edges, like a projected print', on: 0.5 },
  { key: 'fringe', group: 'fx', label: 'Colour fringing', hint: 'red and blue slightly out of register at edges', on: 0.5 },
  { key: 'weave', group: 'video', label: 'Gate weave', hint: 'the frame drifting slightly in the gate', on: 0.5 },
  { key: 'flicker', group: 'video', label: 'Flicker', hint: 'small exposure pulses between frames', on: 0.4 },
  { key: 'dirt', group: 'video', label: 'Dirt, scratches and stains', hint: 'new marks every frame, as on a projected print', on: 0.4 },
  { key: 'opticalSound', group: 'video', label: 'Optical sound', hint: 'narrow, warm sound with a faint hiss', on: 0.5 },
  { key: 'cadence24', group: 'video', label: '24 fps with film motion blur', hint: 'export at 24 frames per second, blending frames like a 180° shutter', bool: true },
  { key: 'rollFlash', group: 'video', label: 'Roll start and end flash', hint: 'light burning in at the start and end of the roll', bool: true },
];
const FORMATS = [
  ['none', 'Off'], ['35mm', '35mm'], ['16mm', '16mm'], ['super8', 'Super 8'],
];
// What choosing a film format changes: frame shape, grain, softness, gate.
const FORMAT_SETTINGS = {
  none: {},
  '35mm': { aspect: '1.85:1', grainSize: 1.0, soften: 0.3, vignette: 0.15, frame: 'none' },
  '16mm': { aspect: '5:3', grainSize: 1.55, soften: 0.55, vignette: 0.3, frame: 'none', weave: 0.45 },
  super8: { aspect: '4:3', grainSize: 2.1, soften: 0.85, vignette: 0.55, frame: 'gate', weave: 0.75, flicker: 0.4 },
};
function applyFormat(id) {
  const f = FORMAT_SETTINGS[id] || {};
  state.params.format = id;
  for (const [k, v] of Object.entries(f)) {
    if (k === 'aspect') continue;
    state.params[k] = v;
  }
  if (f.grainSize) {
    const d = stockDefaults(state.params.stock);
    state.params.grain = +(d.grain * (id === 'super8' ? 1.4 : id === '16mm' ? 1.2 : 1)).toFixed(3);
  }
  if (f.aspect) { setAspect(f.aspect); return; }
  syncAll(); requestRender(); commit();
}
function buildVideoControls() {
  segButtons($('profileList'), [['auto', 'Auto'], ['standard', 'Standard'], ['flog', 'F-Log'], ['flog2', 'F-Log2']], (id) => {
    state.params.profile = id; syncAll(); requestRender(); commit();
  });
  segButtons($('formatList'), FORMATS, (id) => applyFormat(id));
  for (const host of [$('motionToggles'), $('fxToggles')]) host.innerHTML = '';
  for (const m of MOTION) {
    const row = document.createElement('div');
    row.className = 'motion';
    row.dataset.key = m.key;
    row.innerHTML = `<label class="check"><input type="checkbox"> <span>${m.label}<small class="hint">${m.hint}</small></span></label>`
      + (m.bool ? '' : `<input type="range" min="0.05" max="1" step="0.01" aria-label="${m.label} strength">`);
    row.querySelector('label').appendChild(infoButton(m.key));
    const box = row.querySelector('input[type=checkbox]');
    const range = row.querySelector('input[type=range]');
    box.addEventListener('change', () => {
      state.params[m.key] = m.bool ? box.checked : (box.checked ? (state.params[`${m.key}Last`] || m.on) : 0);
      syncAll(); requestRender(); commit();
    });
    range?.addEventListener('input', () => { state.params[m.key] = parseFloat(range.value); state.params[`${m.key}Last`] = state.params[m.key]; requestRender(); });
    range?.addEventListener('change', () => commit());
    (m.group === 'fx' ? $('fxToggles') : $('motionToggles')).appendChild(row);
  }
}
function syncVideoControls() {
  $('videoGroup').hidden = !state.video;
  if (!state.video) return;
  pressed('#profileList button', state.params.profile || 'auto');
  const det = state.video.clips.find((c) => c.kind === 'video')?.detected;
  const prof = state.params.profile || 'auto';
  $('profileNote').textContent = prof === 'auto'
    ? (det ? 'Looks like log footage, decoded as F-Log2. Pick F-Log if you shot that.' : 'Looks like a normal (Rec.709) clip.')
    : prof === 'standard' ? '' : 'Decoded to scene light before the film look.';
  pressed('#formatList button', state.params.format || 'none');
  if (!document.activeElement?.closest?.('.title-card')) renderTitles();
}
// ---- titles (video)
function titleTime() { return state.video ? state.video.time : 0; }
function renderTitles() {
  const host = $('titleList');
  host.innerHTML = '';
  const list = state.params.titles || [];
  if (!list.length) host.innerHTML = '<p class="note" style="margin:0">No titles yet.</p>';
  list.forEach((ti, idx) => {
    const card = document.createElement('div');
    card.className = 'title-card';
    card.innerHTML = `
      <textarea rows="2" aria-label="Title text"></textarea>
      <div class="row">
        <select class="t-font" aria-label="Font">${FONTS.map((f) => `<option value="${f.id}" style="font-family:'${f.family}'">${f.label}</option>`).join('')}</select>
        <select class="t-pos" aria-label="Position">${POSITIONS.map(([id, l]) => `<option value="${id}">${l}</option>`).join('')}</select>
        <select class="t-col" aria-label="Colour"><option value="white">White</option><option value="cream">Cream</option><option value="yellow">Yellow</option></select>
      </div>
      <div class="row t-size"><span class="note" style="margin:0">Size</span><input type="range" min="0.03" max="0.18" step="0.005" aria-label="Size"></div>
      <div class="row t-times">
        <label>From <input type="number" class="t-start" min="0" step="0.1"></label><button class="btn ghost small t-now-start" title="Set to the current playback time">Now</button>
        <label>to <input type="number" class="t-end" min="0" step="0.1"></label><button class="btn ghost small t-now-end" title="Set to the current playback time">Now</button>
      </div>
      <div class="row"><label class="check" style="margin:0"><input type="checkbox" class="t-shadow"> Soft shadow</label><button class="btn ghost small t-del" style="margin-left:auto">Remove</button></div>`;
    const q = (sel) => card.querySelector(sel);
    q('textarea').value = ti.text;
    q('.t-font').value = ti.font; q('.t-pos').value = ti.pos; q('.t-col').value = ti.colour;
    q('.t-size input').value = ti.size;
    q('.t-start').value = ti.start; q('.t-end').value = ti.end;
    q('.t-shadow').checked = ti.shadow !== false;
    const set = (k, v, save = true) => { ti[k] = v; requestRender(); state.timeline?.render(); if (save) commitSoon(); };
    q('textarea').addEventListener('input', (e) => set('text', e.target.value));
    q('.t-font').addEventListener('change', (e) => set('font', e.target.value));
    q('.t-pos').addEventListener('change', (e) => set('pos', e.target.value));
    q('.t-col').addEventListener('change', (e) => set('colour', e.target.value));
    q('.t-size input').addEventListener('input', (e) => set('size', parseFloat(e.target.value)));
    q('.t-start').addEventListener('change', (e) => set('start', Math.max(0, parseFloat(e.target.value) || 0)));
    q('.t-end').addEventListener('change', (e) => set('end', Math.max(0, parseFloat(e.target.value) || 0)));
    q('.t-shadow').addEventListener('change', (e) => set('shadow', e.target.checked));
    q('.t-now-start').addEventListener('click', () => { set('start', +titleTime().toFixed(1)); q('.t-start').value = ti.start; });
    q('.t-now-end').addEventListener('click', () => { set('end', +titleTime().toFixed(1)); q('.t-end').value = ti.end; });
    q('.t-del').addEventListener('click', () => { list.splice(idx, 1); renderTitles(); requestRender(); state.timeline?.render(); commit(); });
    card.dataset.index = idx;
    host.appendChild(card);
  });
}
let commitTimer;
function commitSoon() { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 700); }
function addTitle() {
  state.params.titles = [...(state.params.titles || []), newTitle(titleTime())];
  renderTitles(); requestRender(); state.timeline?.render(); commit();
  showTitleCard(state.params.titles.length - 1);
}
$('btnAddTitle').addEventListener('click', addTitle);
$('btnAddTitleTl').addEventListener('click', addTitle);
// Opens the Frame tab at a title's card, so its words and font can be edited.
function showTitleCard(i) {
  document.querySelector('.tabs button[data-tab="frame"]')?.click();
  const card = document.querySelector(`.title-card[data-index="${i}"]`);
  if (!card) return;
  card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 900);
}

function syncToggles() {
  for (const m of MOTION) {
    const row = document.querySelector(`.motion[data-key="${m.key}"]`);
    if (!row) continue;
    const v = state.params[m.key] || 0;
    row.querySelector('input[type=checkbox]').checked = !!v;
    const range = row.querySelector('input[type=range]');
    if (range) { range.hidden = !(v > 0); range.value = v || m.on; }
  }
}

function buildEras() {
  segButtons($('eraList'), ERAS.map((e) => [e.id, e.label]), (id) => {
    store('filmlab:era', id);
    if (state.photo || state.video) applySuggestion(id);
    else { state.params.era = id; syncAll(); }
  });
  $('btnSuggest').addEventListener('click', () => applySuggestion(currentEra()));
}

// ---------------------------------------------------------------- photos
function previewEdge() {
  const screen = Math.max(window.screen.width, window.screen.height) * Math.min(2, window.devicePixelRatio || 1);
  return Math.max(1400, Math.min(2560, Math.round(screen)));
}

function closeVideo() {
  state.timeline?.destroy(); state.timeline = null;
  if (state.video) { state.video.close(); state.video = null; }
  $('timeline').hidden = true;
}

async function openItem(item) {
  if (isVideo(item.name)) return openVideo(item);
  return openPhoto(item);
}

async function openPhoto(item, { keepLibrary = false } = {}) {
  busy('Reading ' + item.name + '…');
  try {
    const bytes = item.file
      ? await item.file.arrayBuffer()
      : await (await api('file?path=' + encodeURIComponent(item.path))).arrayBuffer();
    const kind = kindOf(item.name);
    if (!kind) throw new Error('Not a photo this editor can open.');
    busy(kind === 'raw' ? 'Developing RAW…' : 'Decoding…');
    await nextFrame();
    const decoded = await decode(bytes.slice(0), item.name, 'preview');
    const preview = fit(decoded, previewEdge());
    const small = fit(preview, 240);

    closeVideo();
    if (state.zoom) setZoom(false);
    engine.release(state.src);
    engine.release(state.thumbSrc);
    engine.setSeed(item.name);
    state.src = engine.upload(preview);
    state.thumbSrc = engine.upload(small);
    const refH = decoded.full ? decoded.full.h : decoded.height;
    const date = decoded.meta?.date || (item.mtime ? new Date(item.mtime) : item.file?.lastModified ? new Date(item.file.lastModified) : null);
    state.photo = {
      ...item, bytes, kind, decoded: kind === 'raw' ? null : decoded, refH,
      meta: decoded.meta || {}, previewImg: preview, small, date, full: null,
    };
    const saved = await loadEdit(item);
    if (saved) {
      state.params = saved;
      $('suggestReason').textContent = '';
    } else {
      // First open: start from a look suggested for this photo and the chosen era.
      state.params = defaultParams(state.params.stock);
      applySuggestion(currentEra(), { quiet: true });
    }
    resetHistory();

    $('fileName').textContent = item.name;
    const m = state.photo.meta;
    $('fileMeta').textContent = [m.camera, m.focal, m.aperture, m.shutter, m.iso].filter(Boolean).join('  ');
    $('viewer').classList.add('has-image');
    for (const id of ['btnExport', 'btnCompare', 'btnZoom']) $(id).disabled = false;
    document.querySelectorAll('#libGrid .lib-item').forEach((el) => el.classList.toggle('current', el.dataset.id === itemId(item)));
    syncAll();
    drawView();
    scheduleThumbs(50);
    if (!keepLibrary && window.matchMedia('(max-width: 860px)').matches) $('library').hidden = true;
    return true;
  } catch (e) {
    console.error(e);
    toast(`Could not open ${item.name}: ${e.message}`, true, 6000);
    return false;
  } finally {
    busy(null);
  }
}

$('fileInput').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) openItem({ name: f.name, file: f, path: null });
  e.target.value = '';
});
$('viewer').addEventListener('dragover', (e) => { e.preventDefault(); });
$('viewer').addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  if (files.length > 1) { addLocalFiles(files, { open: true }); return; }
  const f = files[0];
  if (f) openItem({ name: f.name, file: f, path: null });
});

// Full-resolution image, developed once and kept for zoom and export.
async function ensureFull(fast) {
  const ph = state.photo;
  if (ph.kind !== 'raw') return ph.decoded;
  // A best-quality development serves fast requests too.
  if (ph.full && (!ph.full.fast || ph.full.fast === fast)) return ph.full.img;
  const img = await decodeRaw(ph.bytes.slice(0), { half: false, fast });
  ph.full = { img, fast };
  return img;
}
function devFast() { return (store('filmlab:dev') || 'best') === 'fast'; }

// ---------------------------------------------------------------- edits
function editKey(item) { return item.path ? null : `filmlab:edit:${item.name}:${item.file?.size}`; }

async function loadEditFor(path) {
  const res = await fetch('api/edit?path=' + encodeURIComponent(path));
  return res.ok ? res.json() : null;
}
async function saveEditFor(path, params) {
  await api('edit?path=' + encodeURIComponent(path), { method: 'PUT', body: JSON.stringify(params), headers: { 'Content-Type': 'application/json' } });
}

async function loadEdit(item) {
  try {
    if (item.path && state.host) {
      const saved = await loadEditFor(item.path);
      return saved ? { ...defaultParams(), ...saved } : null;
    }
    const saved = store(editKey(item));
    return saved ? { ...defaultParams(), ...saved } : null;
  } catch { return null; }
}

let saveTimer;
function saveEdit() {
  if (!state.photo && !state.video) return;
  clearTimeout(saveTimer);
  const item = state.video ? state.video.item : state.photo;
  const params = clone(state.params);
  // A film keeps its clip list with the first clip's edit.
  if (state.video) params.sequence = state.video.clips.map((c) => ({ name: c.name, path: c.path, kind: c.kind, in: +c.in.toFixed(3), out: +c.out.toFixed(3) }));
  saveTimer = setTimeout(async () => {
    try {
      if (item.path && state.host) await saveEditFor(item.path, params);
      else store(editKey(item), params);
    } catch (e) { console.warn('Could not save edit', e); }
  }, 600);
}

// ---------------------------------------------------------------- compare & split
function setCompare(on) {
  if (!state.src || state.compare === on) return;
  state.compare = on;
  $('compareTag').hidden = !on;
  requestRender();
}
$('btnCompare').addEventListener('click', () => {
  state.split = state.split == null ? 0.5 : null;
  $('btnCompare').classList.toggle('active', state.split != null);
  requestRender();
});
(() => {
  const line = $('splitLine');
  let dragging = false;
  line.addEventListener('pointerdown', (e) => { dragging = true; line.setPointerCapture(e.pointerId); e.stopPropagation(); });
  line.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = imageRect(lastMargins), sr = $('stage').getBoundingClientRect();
    state.split = clamp((e.clientX - sr.left - r.left) / r.width, 0, 1);
    requestRender();
  });
  const end = () => { dragging = false; };
  line.addEventListener('pointerup', end);
  line.addEventListener('pointercancel', end);
})();
let holdTimer;
view.addEventListener('pointerdown', () => { if (!state.cropMode) holdTimer = setTimeout(() => setCompare(true), 280); });
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => view.addEventListener(ev, () => {
  clearTimeout(holdTimer);
  setCompare(false);
}));
view.addEventListener('dblclick', (e) => {
  if (state.cropMode || !state.src) return;
  const r = view.getBoundingClientRect();
  const m = lastMargins;
  const fx = ((e.clientX - r.left) / r.width * view.width - m.l) / (view.width - m.l - m.r);
  const fy = ((e.clientY - r.top) / r.height * view.height - m.t) / (view.height - m.t - m.b);
  setZoom(true, clamp(fx, 0, 1), clamp(fy, 0, 1));
});
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type="text"]')) return;
  if (e.key === 'c' && !e.repeat) setCompare(true);
  if (e.key === 'z' && !e.ctrlKey && !e.metaKey && !e.repeat && state.src) setZoom(!state.zoom);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); stepHistory(e.shiftKey ? 1 : -1); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); stepHistory(1); }
});
window.addEventListener('keyup', (e) => { if (e.key === 'c') setCompare(false); });

// ---------------------------------------------------------------- 1:1 zoom
const zoomCanvas = $('zoomView');
async function setZoom(on, fx = 0.5, fy = 0.5) {
  if (!on) {
    state.zoom = null;
    $('viewer').classList.remove('zooming');
    zoomCanvas.hidden = true;
    $('zoomTag').hidden = true;
    $('btnZoom').classList.remove('active');
    requestRender();
    return;
  }
  if (!state.photo) return;
  try {
    if (state.photo.kind === 'raw' && !state.photo.full) {
      busy('Developing at full size for 1:1 zoom (once per photo)…', { clock: true });
      await nextFrame();
    }
    const full = await ensureFull(devFast());
    const out = outputSize(state.params, full.width, full.height);
    state.zoom = { cx: fx * out.w, cy: fy * out.h };
    $('viewer').classList.add('zooming');
    zoomCanvas.hidden = false;
    $('zoomTag').hidden = false;
    $('btnZoom').classList.add('active');
    drawZoom();
  } catch (e) {
    toast('Could not zoom: ' + e.message, true);
  } finally {
    busy(null);
  }
}
$('btnZoom').addEventListener('click', () => setZoom(!state.zoom));

function drawZoom() {
  const ph = state.photo;
  const full = ph.kind === 'raw' ? ph.full?.img : ph.decoded;
  if (!full) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.min(2048, Math.round(zoomCanvas.clientWidth * dpr));
  const H = Math.min(2048, Math.round(zoomCanvas.clientHeight * dpr));
  if (!W || !H) return;
  if (zoomCanvas.width !== W || zoomCanvas.height !== H) { zoomCanvas.width = W; zoomCanvas.height = H; }
  const out = outputSize(state.params, full.width, full.height);
  const z = state.zoom;
  z.cx = clamp(z.cx, Math.min(W / 2, out.w / 2), Math.max(out.w - W / 2, out.w / 2));
  z.cy = clamp(z.cy, Math.min(H / 2, out.h / 2), Math.max(out.h - H / 2, out.h / 2));
  const rect = {
    x: Math.max(0, Math.round(z.cx - W / 2)), y: Math.max(0, Math.round(z.cy - H / 2)),
  };
  rect.w = Math.min(W, out.w - rect.x);
  rect.h = Math.min(H, out.h - rect.y);
  const p = state.compare ? neutralOf(state.params) : state.params;
  const img = engine.renderRegion(full, state.src, p, ph.refH, rect);
  const ctx = zoomCanvas.getContext('2d');
  ctx.fillStyle = '#0d0c0b';
  ctx.fillRect(0, 0, W, H);
  ctx.putImageData(img, Math.round((W - rect.w) / 2), Math.round((H - rect.h) / 2));
}
(() => {
  let drag = null;
  zoomCanvas.addEventListener('pointerdown', (e) => {
    zoomCanvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, cx: state.zoom.cx, cy: state.zoom.cy };
  });
  zoomCanvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    state.zoom.cx = drag.cx - (e.clientX - drag.x) * dpr;
    state.zoom.cy = drag.cy - (e.clientY - drag.y) * dpr;
    requestRender();
  });
  const end = () => { drag = null; };
  zoomCanvas.addEventListener('pointerup', end);
  zoomCanvas.addEventListener('pointercancel', end);
  zoomCanvas.addEventListener('dblclick', () => setZoom(false));
})();

// ---------------------------------------------------------------- light
$('btnAuto').addEventListener('click', () => {
  if (!state.photo) return;
  const img = state.photo.previewImg;
  const ev = img.kind === 'linear16' ? autoExposure(img, engine.baseline) : 0;
  setParam('exposure', Math.round(ev * 20) / 20);
  scheduleThumbs(); commit();
});
$('btnResetLight').addEventListener('click', () => {
  for (const s of SLIDERS.light) setParam(s.key, defaultFor(s.key));
  scheduleThumbs(); commit();
});

// ---------------------------------------------------------------- recipes & presets
async function loadRecipes() {
  if (!state.host) return;
  try {
    state.recipes = await (await api('recipes')).json();
  } catch { state.recipes = []; }
  const host = $('recipeList');
  host.innerHTML = '';
  for (const r of state.recipes) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.innerHTML = `${escapeHtml(r.name)} <small>${escapeHtml(r.settings.film_simulation || '')}</small>`;
    b.title = 'Apply this recipe';
    b.addEventListener('click', () => {
      state.params = paramsFromRecipe(r.settings, state.params);
      syncAll(); requestRender(); scheduleThumbs(); commit();
      toast(`Applied ${r.name}`);
    });
    host.appendChild(b);
  }
  $('recipeGroup').hidden = state.recipes.length === 0;
}

// Settings that belong to one photo and are not part of a "look".
const PER_PHOTO = ['crop', 'angle', 'aspect', 'exposure', 'touched', 'variation'];
function lookOf(p) {
  const out = clone(p);
  for (const k of PER_PHOTO) delete out[k];
  return out;
}

async function loadPresets() {
  try {
    state.presets = state.host ? await (await api('presets')).json() : store('filmlab:presets') || [];
  } catch { state.presets = store('filmlab:presets') || []; }
  renderPresets();
}
async function savePresets() {
  try {
    if (state.host) {
      await api('presets', { method: 'PUT', body: JSON.stringify(state.presets), headers: { 'Content-Type': 'application/json' } });
    } else store('filmlab:presets', state.presets);
  } catch (e) { toast('Could not save looks: ' + e.message, true); }
}
function renderPresets() {
  const host = $('presetList');
  host.innerHTML = '';
  if (!state.presets.length) host.innerHTML = '<span class="note">None yet. Tune a photo, name it below and save.</span>';
  state.presets.forEach((pr, i) => {
    const b = document.createElement('span');
    b.className = 'chip';
    b.innerHTML = `<span>${escapeHtml(pr.name)}</span> <small>${escapeHtml(STOCK_BY_ID[pr.params.stock]?.name || '')}</small><span class="x" title="Delete">✕</span>`;
    b.addEventListener('click', async (e) => {
      if (e.target.classList.contains('x')) {
        state.presets.splice(i, 1);
        renderPresets();
        await savePresets();
        return;
      }
      state.params = { ...defaultParams(), ...lookOf(pr.params), ...pick(state.params, PER_PHOTO) };
      syncAll(); requestRender(); scheduleThumbs(); commit();
    });
    host.appendChild(b);
  });
}
function pick(o, keys) {
  const out = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = clone(o[k]);
  return out;
}
$('btnSavePreset').addEventListener('click', async () => {
  const name = $('presetName').value.trim();
  if (!name) { $('presetName').focus(); return; }
  const existing = state.presets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
  const entry = { name, params: lookOf(state.params) };
  if (existing >= 0) state.presets[existing] = entry; else state.presets.push(entry);
  $('presetName').value = '';
  renderPresets();
  await savePresets();
  toast(`Saved “${name}”`);
});

// ---------------------------------------------------------------- library
const ICON_DIR = '<svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3z"/></svg>';

// A library entry's id: its path in the phone's folder, or a local:… key for files picked here.
const itemId = (e) => e.path || e.key;
function itemOf(e) {
  return e.file
    ? { name: e.name, file: e.file, path: null, key: e.key, mtime: e.mtime }
    : { name: e.name, path: e.path, mtime: e.mtime };
}
const canPickFolder = !IN_APP && 'webkitdirectory' in document.createElement('input')
  && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function openDir(dir) {
  return state.source === 'local' ? openLocalDir(dir) : openHostDir(dir);
}

async function openHostDir(dir) {
  state.dir = dir;
  $('libGrid').innerHTML = '';
  $('libNote').textContent = 'Loading…';
  try {
    const data = await (await api('list?dir=' + encodeURIComponent(dir))).json();
    if (state.source !== 'host') return;
    renderLibrary(data);
    const n = data.entries.filter((e) => e.type !== 'dir').length;
    $('libNote').textContent = data.entries.length ? '' : 'No photos in this folder.';
    if (data.truncated) $('libNote').textContent = `Showing the newest ${n} photos.`;
  } catch (e) {
    $('libNote').textContent = 'Could not list photos: ' + e.message;
  }
}

// Files picked on this device, shown as folders like the phone's library.
function localListing(dir) {
  const L = state.local;
  const prefix = dir ? dir + '/' : '';
  const dirs = new Map();
  const files = [];
  for (const f of L?.files || []) {
    if (!f.rel.startsWith(prefix)) continue;
    const rest = f.rel.slice(prefix.length);
    const i = rest.indexOf('/');
    if (i >= 0) {
      const name = rest.slice(0, i);
      if (!dirs.has(name)) dirs.set(name, { type: 'dir', name, path: prefix + name });
    } else {
      files.push({ type: 'image', name: f.file.name, key: 'local:' + f.rel, file: f.file, size: f.file.size, mtime: f.file.lastModified });
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  files.sort((a, b) => (b.mtime - a.mtime) || byName(a, b));
  return { dir, rootName: L?.rootName || 'Picked', entries: [...[...dirs.values()].sort(byName), ...files] };
}

function openLocalDir(dir) {
  state.dir = dir;
  const data = localListing(dir);
  renderLibrary(data);
  if (!state.local?.files.length) {
    $('crumbs').innerHTML = '';
    $('libNote').textContent = IN_APP
      ? 'Pick photos or videos from the phone’s gallery or files. They open here without changing the originals.'
      : canPickFolder
        ? 'Choose a folder or some files from this computer. They stay on this computer; nothing is uploaded until you save an export.'
        : 'Choose some photos or videos from this device.';
  } else {
    $('libNote').textContent = data.entries.length ? '' : 'No photos in this folder.';
  }
}

function renderLibrary(data) {
  const navigate = (d) => openDir(d);
  state.entries = data.entries;
  const grid = $('libGrid');
  grid.innerHTML = '';
  const crumbs = $('crumbs');
  crumbs.innerHTML = '';
  const parts = data.dir ? data.dir.split('/') : [];
  const mk = (label, target) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => navigate(target));
    crumbs.appendChild(b);
  };
  mk(data.rootName || 'Photos', '');
  parts.forEach((p, i) => {
    const s = document.createElement('span'); s.textContent = '/'; crumbs.appendChild(s);
    mk(p, parts.slice(0, i + 1).join('/'));
  });
  const currentId = state.photo ? itemId(state.photo) : state.video ? itemId(state.video.item) : null;
  for (const e of data.entries) {
    const b = document.createElement('button');
    b.className = 'lib-item' + (e.type === 'dir' ? ' dir' : '');
    if (e.type === 'dir') {
      b.innerHTML = `<span class="inner">${ICON_DIR}<span>${escapeHtml(e.name)}</span></span>`;
      b.addEventListener('click', () => navigate(e.path));
    } else {
      const id = itemId(e);
      b.dataset.id = id;
      const ext = e.name.split('.').pop().toUpperCase();
      const vid = isVideo(e.name);
      const raw = kindOf(e.name) === 'raw';
      b.innerHTML = (e.file ? '' : `<img loading="lazy" alt="" src="api/thumb?path=${encodeURIComponent(e.path)}&m=${e.mtime}">`)
        + `<span class="badge${raw ? ' raw' : vid ? ' video' : ''}">${escapeHtml(ext)}</span>`
        + `<span class="name">${escapeHtml(e.name.replace(/\.[^.]+$/, ''))}</span>`;
      b.title = e.name;
      if (e.file) localThumb(e, b);
      else b.querySelector('img')?.addEventListener('error', (ev) => { ev.target.remove(); if (vid) videoThumb(e, b); });
      b.addEventListener('click', () => {
        if (state.select.on) { toggleSelected(id, b); return; }
        openItem(itemOf(e));
      });
      if (id === currentId) b.classList.add('current');
      if (state.select.paths.has(id)) b.classList.add('selected');
    }
    grid.appendChild(b);
  }
}

// ---- thumbnails for files picked on this device, made as tiles scroll into view
const localThumbUrls = new Map();
const localThumbQueue = [];
let localThumbBusy = false;
let thumbObserver = null;
function setTileImage(tile, url) {
  if (tile.querySelector(':scope > img')) return;
  const img = document.createElement('img');
  img.alt = '';
  img.src = url;
  tile.prepend(img);
}
function localThumb(entry, tile) {
  const url = localThumbUrls.get(entry.key);
  if (url) { setTileImage(tile, url); return; }
  if (url === null) return; // could not be previewed
  if (!('IntersectionObserver' in window)) { queueLocalThumb(entry, tile); return; }
  thumbObserver ||= new IntersectionObserver((list) => {
    for (const en of list) {
      if (!en.isIntersecting) continue;
      thumbObserver.unobserve(en.target);
      const job = en.target._thumbJob;
      if (job) queueLocalThumb(job.entry, job.tile);
    }
  }, { rootMargin: '300px' });
  tile._thumbJob = { entry, tile };
  thumbObserver.observe(tile);
}
function queueLocalThumb(entry, tile) {
  if (isVideo(entry.name)) { videoThumb(entry, tile); return; }
  localThumbQueue.push({ entry, tile });
  if (!localThumbBusy) nextLocalThumb();
}
async function nextLocalThumb() {
  const job = localThumbQueue.shift();
  if (!job) { localThumbBusy = false; return; }
  localThumbBusy = true;
  const { entry, tile } = job;
  if (tile.isConnected && !localThumbUrls.has(entry.key)) {
    try {
      const blob = await localThumbnail(entry.file, entry.name);
      const url = blob ? URL.createObjectURL(blob) : null;
      localThumbUrls.set(entry.key, url);
      if (url) document.querySelectorAll(`.lib-item[data-id="${CSS.escape(entry.key)}"]`).forEach((t) => setTileImage(t, url));
    } catch (e) {
      console.warn('No thumbnail for', entry.name, e);
      localThumbUrls.set(entry.key, null);
    }
  }
  nextLocalThumb();
}

// ---- picking files and folders on this device
function addLocalFiles(fileList, { folder = false, open = false } = {}) {
  const files = [...fileList].filter((f) => !f.name.startsWith('.') && (kindOf(f.name) || isVideo(f.name)));
  if (!files.length) { toast('None of those are photos or videos this editor can open.', true); return; }
  if (folder) {
    // webkitRelativePath is "Chosen folder/sub/photo.raf".
    const first = files[0].webkitRelativePath || files[0].name;
    const rootName = first.includes('/') ? first.split('/')[0] : 'Folder';
    const list = [];
    for (const f of files) {
      const rel = (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name;
      if (rel.split('/').some((p) => p.startsWith('.'))) continue;
      list.push({ rel, file: f });
    }
    state.local = { rootName, kind: 'folder', files: list };
  } else {
    const keep = state.local?.kind === 'files' ? state.local.files : [];
    const seen = new Set(keep.map((x) => `${x.file.name}|${x.file.size}|${x.file.lastModified}`));
    const taken = new Set(keep.map((x) => x.rel));
    const list = [...keep];
    for (const f of files) {
      const sig = `${f.name}|${f.size}|${f.lastModified}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      let rel = f.name, n = 2;
      while (taken.has(rel)) rel = f.name.replace(/(\.[^.]*)?$/, ` (${n++})$1`);
      taken.add(rel);
      list.push({ rel, file: f });
    }
    state.local = { rootName: IN_APP ? 'Picked' : 'Picked files', kind: 'files', files: list };
  }
  setSelecting(false);
  setSource('local', { load: false });
  $('library').hidden = false;
  openLocalDir('');
  const n = state.local.files.length;
  toast(`${n} ${n === 1 ? 'file' : 'files'} in the library.`);
  if (open) {
    const firstFile = localListing('').entries.find((e) => e.type !== 'dir');
    if (firstFile) openItem(itemOf(firstFile));
  }
}

function setSource(src, { load = true } = {}) {
  if (src === 'host' && !state.host) src = 'local';
  if (state.source !== src) setSelecting(false);
  state.source = src;
  store('filmlab:source', src);
  $('srcHost').setAttribute('aria-pressed', String(src === 'host'));
  $('srcLocal').setAttribute('aria-pressed', String(src === 'local'));
  $('btnChangeFolder').hidden = src !== 'host' || !state.host?.canBrowse;
  $('btnPickFolder').hidden = src !== 'local' || !canPickFolder;
  $('btnPickFiles').hidden = src !== 'local';
  $('btnLocalClear').hidden = src !== 'local' || !state.local?.files.length;
  if (load) openDir('');
}

function setupSources() {
  const host = state.host;
  // Without the app there is no phone folder; with it, both sources.
  $('srcSeg').hidden = !host;
  if (host) {
    const dev = host.deviceLabel || 'phone';
    $('srcHost').textContent = IN_APP ? 'Phone folder' : dev[0].toUpperCase() + dev.slice(1);
    $('srcLocal').textContent = IN_APP ? 'Picked photos' : 'This computer';
  }
  $('btnPickFiles').firstChild.textContent = IN_APP ? 'Pick photos' : 'Choose files';
  const saved = store('filmlab:source');
  setSource(host && saved !== 'local' ? 'host' : 'local', { load: false });
}

$('srcHost').addEventListener('click', () => setSource('host'));
$('srcLocal').addEventListener('click', () => setSource('local'));
$('localDirInput').addEventListener('change', (e) => {
  if (e.target.files.length) addLocalFiles(e.target.files, { folder: true });
  e.target.value = '';
});
$('localFilesInput').addEventListener('change', (e) => {
  if (e.target.files.length) addLocalFiles(e.target.files);
  e.target.value = '';
});
$('btnLocalClear').addEventListener('click', () => {
  state.local = null;
  for (const url of localThumbUrls.values()) if (url) URL.revokeObjectURL(url);
  localThumbUrls.clear();
  setSelecting(false);
  setSource('local');
});

// ---- choosing another folder on the phone
let folderPath = null;
async function openFolders(path) {
  $('folders').hidden = false;
  $('folderNote').textContent = 'Loading…';
  $('btnUseFolder').disabled = true;
  try {
    const data = await (await api('folders' + (path ? '?path=' + encodeURIComponent(path) : ''))).json();
    folderPath = data.path;
    const places = $('folderPlaces');
    places.innerHTML = '';
    for (const pl of data.places) {
      const b = document.createElement('button');
      b.textContent = pl.label;
      b.setAttribute('aria-pressed', String(pl.path === data.path));
      b.addEventListener('click', () => openFolders(pl.path));
      places.appendChild(b);
    }
    const crumbs = $('folderCrumbs');
    crumbs.innerHTML = '';
    const base = data.base;
    const rel = base && data.path !== base.path ? data.path.slice(base.path.length).split('/').filter(Boolean) : [];
    const mk = (label, target) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => openFolders(target));
      crumbs.appendChild(b);
    };
    if (base) {
      mk(base.label, base.path);
      rel.forEach((p, i) => {
        const s = document.createElement('span'); s.textContent = '/'; crumbs.appendChild(s);
        mk(p, base.path + '/' + rel.slice(0, i + 1).join('/'));
      });
    } else {
      mk(data.name, data.path);
    }
    crumbs.scrollLeft = crumbs.scrollWidth;
    const list = $('folderList');
    list.innerHTML = '';
    if (data.parent) {
      const up = document.createElement('button');
      up.className = 'up';
      up.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg><span>Up</span>';
      up.addEventListener('click', () => openFolders(data.parent));
      list.appendChild(up);
    }
    for (const d of data.dirs) {
      const b = document.createElement('button');
      b.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3z"/></svg><span>${escapeHtml(d.name)}</span>`;
      b.addEventListener('click', () => openFolders(d.path));
      list.appendChild(b);
    }
    if (!data.dirs.length) list.insertAdjacentHTML('beforeend', '<div class="empty-note">No folders inside this one.</div>');
    list.scrollTop = 0;
    const n = data.photos;
    $('folderNote').textContent = (n ? `${n} photo${n === 1 ? '' : 's'} or video${n === 1 ? '' : 's'} here` : 'No photos directly in this folder')
      + (data.path === data.current ? ' · showing now' : '');
    $('btnUseFolder').disabled = false;
  } catch (e) {
    $('folderNote').textContent = 'Could not open that folder: ' + e.message;
    if (folderPath) $('btnUseFolder').disabled = false;
  }
}
$('btnChangeFolder').addEventListener('click', () => openFolders(state.host?.photoRoot || ''));
$('btnFoldersClose').addEventListener('click', () => { $('folders').hidden = true; });
$('folders').addEventListener('click', (e) => { if (e.target === $('folders')) $('folders').hidden = true; });
$('btnUseFolder').addEventListener('click', async () => {
  if (!folderPath) return;
  try {
    const data = await (await api('root?path=' + encodeURIComponent(folderPath), { method: 'PUT' })).json();
    state.host.photoRoot = data.photoRoot;
    $('folders').hidden = true;
    assetDir = null;
    setSelecting(false);
    setSource('host');
    toast(`Showing ${data.rootName}`);
  } catch (e) {
    toast('Could not use that folder: ' + e.message, true, 5000);
  }
});

$('btnLibrary').addEventListener('click', () => {
  const lib = $('library');
  lib.hidden = !lib.hidden;
  if (!lib.hidden && !$('libGrid').childElementCount) openDir(state.dir);
});
$('btnLibClose').addEventListener('click', () => { $('library').hidden = true; });

// ---------------------------------------------------------------- batch
// Finds a selected item, also when it lies in another folder than the one shown.
function entryById(id) {
  const shown = state.entries.find((e) => e.type !== 'dir' && itemId(e) === id);
  if (shown) return shown;
  if (id.startsWith('local:')) {
    const f = state.local?.files.find((x) => 'local:' + x.rel === id);
    return f ? { type: 'image', name: f.file.name, key: id, file: f.file, mtime: f.file.lastModified } : null;
  }
  return { type: 'image', name: id.split('/').pop(), path: id };
}
function setSelecting(on) {
  state.select.on = on;
  if (!on) state.select.paths.clear();
  $('library').classList.toggle('selecting', on);
  $('btnSelect').textContent = on ? 'Done' : 'Select';
  $('batchBar').hidden = !on;
  document.querySelectorAll('#libGrid .lib-item.selected').forEach((el) => { if (!on) el.classList.remove('selected'); });
  syncBatch();
}
function toggleSelected(id, el) {
  const s = state.select.paths;
  if (s.has(id)) s.delete(id); else s.add(id);
  el.classList.toggle('selected', s.has(id));
  syncBatch();
}
function syncBatch() {
  const n = state.select.paths.size;
  $('batchCount').textContent = `${n} selected`;
  $('btnPasteLook').disabled = n === 0 || !state.photo;
  $('btnBatchExport').disabled = n === 0;
}
$('btnSelect').addEventListener('click', () => setSelecting(!state.select.on));
$('btnSelectAll').addEventListener('click', () => {
  for (const e of state.entries) if (e.type !== 'dir' && !isVideo(e.name)) state.select.paths.add(itemId(e));
  document.querySelectorAll('#libGrid .lib-item:not(.dir)').forEach((el) => {
    if (state.select.paths.has(el.dataset.id)) el.classList.add('selected');
  });
  syncBatch();
});
$('btnPasteLook').addEventListener('click', async () => {
  const look = lookOf(state.params);
  const current = state.photo ? itemId(state.photo) : null;
  const items = [...state.select.paths].filter((id) => id !== current).map(entryById).filter(Boolean);
  let done = 0;
  for (const it of items) {
    try {
      if (it.file) {
        const own = store(editKey(it)) || {};
        store(editKey(it), { ...defaultParams(), ...own, ...look, ...pick(own, PER_PHOTO) });
      } else {
        const own = (await loadEditFor(it.path)) || {};
        await saveEditFor(it.path, { ...defaultParams(), ...own, ...look, ...pick(own, PER_PHOTO) });
      }
      done++;
    } catch (e) { console.warn(e); }
  }
  toast(`Pasted the look onto ${done} photo${done === 1 ? '' : 's'}.`);
});
$('btnBatchExport').addEventListener('click', () => {
  const items = [...state.select.paths].map(entryById).filter((e) => e && !isVideo(e.name));
  openExportDialog(items);
});

// ---------------------------------------------------------------- export
const dlg = $('exportDialog');
let batchItems = null;
function openExportDialog(items = null) {
  if (exporting) { dlg.showModal(); return; }
  batchItems = items;
  const raw = items ? items.some((e) => kindOf(e.name) === 'raw') : state.photo?.kind === 'raw';
  $('exTitle').textContent = items ? `Export ${items.length} photo${items.length === 1 ? '' : 's'}` : state.video ? 'Export video' : 'Export';
  $('exDevRow').hidden = !raw;
  $('exQRow').hidden = !!state.video && !items;
  // Films default to full size (up to 4K); photos to 2048 px.
  if (state.video && !items && $('exSize').value === '2048') $('exSize').value = '0';
  $('exDev').value = store('filmlab:dev') || 'best';
  $('exStatus').textContent = raw
    ? 'Full resolution develops the RAW again at full size, which can take a few minutes on a phone.'
      + (IN_APP ? ' You can leave the app: the notification shows how far it has got.' : '')
    : '';
  dlg.querySelector('.progress').hidden = true;
  $('exTime').textContent = '';
  dlg.showModal();
}
$('btnExport').addEventListener('click', () => openExportDialog(null));
$('exQuality').addEventListener('input', (e) => { $('exQOut').textContent = e.target.value; });
$('exDev').addEventListener('change', (e) => store('filmlab:dev', e.target.value));

function exportName(name = state.photo.name, params = state.params) {
  const base = name.replace(/\.[^.]+$/, '');
  const stock = STOCK_BY_ID[params.stock]?.name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'film';
  return `${base}_${stock}.jpg`;
}

// ---- export progress
// LibRaw reports no progress while it develops, so that stage is estimated from
// how long earlier exports took on this device (seconds per megapixel), kept in
// localStorage. Until there is a measurement the bar runs without a percentage.
const STAGES = [['develop', 0.55], ['render', 0.25], ['encode', 0.15], ['save', 0.05]];

class ExportJob {
  constructor(name, profile, megapixels, batch) {
    this.name = name;
    this.profile = profile;           // e.g. "raf-full", "raw-half", "image"
    this.mp = megapixels;
    this.batch = batch;               // { index, count } or null
    this.rates = store('filmlab:exportRates') || {};
    this.t0 = performance.now();
    this.times = {};
    this.stage = null;
    this.fraction = 0;
    this.label = '';
    this.timer = setInterval(() => this.update(), 500);
    this.lastSent = 0;
    dlg.querySelector('.progress').hidden = false;
  }

  expected(stage) {
    const r = this.rates[`${this.profile}:${stage}`];
    return r ? r * this.mp : null;
  }

  begin(stage, label) {
    if (this.stage) this.times[this.stage] = (performance.now() - this.stageStart) / 1000;
    this.stage = stage;
    this.stageStart = performance.now();
    this.fraction = 0;
    this.label = this.batch ? `Photo ${this.batch.index + 1} of ${this.batch.count}: ${label}` : label;
    this.update(true);
  }

  progress(f) { this.fraction = f; this.update(); }

  // Overall fraction 0..1 for this photo, or null when it can't be estimated yet.
  overall() {
    let done = 0;
    for (const [key, share] of STAGES) {
      if (key === this.stage) {
        const el = (performance.now() - this.stageStart) / 1000;
        const exp = this.expected(key);
        let f = this.fraction;
        if (!f && exp) f = Math.min(0.97, el / exp);
        if (!f && !exp && key === 'develop') return null;
        return done + share * f;
      }
      done += share;
    }
    return done;
  }

  remaining() {
    let left = 0, unknown = false, after = false;
    for (const [key] of STAGES) {
      const exp = this.expected(key);
      if (key === this.stage) {
        after = true;
        const el = (performance.now() - this.stageStart) / 1000;
        if (this.fraction > 0.02) left += el / this.fraction - el;
        else if (exp) left += Math.max(exp - el, exp * 0.03);
        else unknown = true;
      } else if (after) {
        if (exp) left += exp; else if (key !== 'save') unknown = true;
      }
    }
    if (unknown) return null;
    // In a batch, assume the remaining photos take about as long as this one.
    if (this.batch && this.batch.perPhoto) left += this.batch.perPhoto * (this.batch.count - this.batch.index - 1);
    return left;
  }

  update(force) {
    const elapsed = (performance.now() - (this.batch?.t0 ?? this.t0)) / 1000;
    let f = this.overall();
    if (f != null && this.batch) f = (this.batch.index + f) / this.batch.count;
    const left = this.remaining();
    const prog = dlg.querySelector('.progress');
    prog.classList.toggle('indeterminate', f == null);
    if (f != null) $('exBar').style.width = `${Math.max(2, f * 100).toFixed(1)}%`;
    const pct = f == null ? '' : `${Math.round(f * 100)} %  ·  `;
    const eta = left == null ? 'first export at this size, timing it' : `about ${fmtTime(left)} left`;
    $('exStatus').textContent = this.label;
    $('exTime').textContent = `${pct}${fmtTime(elapsed)} so far  ·  ${eta}`;
    const now = performance.now();
    if (state.host && (force || now - this.lastSent > 1000)) {
      this.lastSent = now;
      fetch('api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: 'working', name: this.batch ? `${this.batch.count} photos` : this.name, label: this.label,
          percent: f == null ? null : Math.round(f * 100),
          remaining: left == null ? null : Math.round(left),
        }),
      }).catch(() => {});
    }
  }

  // Records timings; returns seconds taken.
  end(ok) {
    clearInterval(this.timer);
    if (this.stage) this.times[this.stage] = (performance.now() - this.stageStart) / 1000;
    if (ok) {
      for (const [key] of STAGES) {
        if (this.times[key] != null && this.mp > 0) {
          const k = `${this.profile}:${key}`;
          const rate = this.times[key] / this.mp;
          this.rates[k] = this.rates[k] ? this.rates[k] * 0.4 + rate * 0.6 : rate;
        }
      }
      store('filmlab:exportRates', this.rates);
    }
    return (performance.now() - this.t0) / 1000;
  }
}

function finishMessage(ok, message, name, t0) {
  dlg.querySelector('.progress').classList.remove('indeterminate');
  if (ok) $('exBar').style.width = '100%';
  $('exStatus').textContent = message;
  $('exTime').textContent = `Took ${fmtTime((performance.now() - t0) / 1000)}.`;
  if (state.host) {
    fetch('api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: ok ? 'done' : 'failed', name, label: message }),
    }).catch(() => {});
  }
}

let exporting = false;

function exportPlan() {
  const maxEdge = parseInt($('exSize').value, 10) || 0;
  const ph = state.photo;
  const c = cropOf(state.params);
  const refW = ph.refH * (ph.previewImg.width / ph.previewImg.height);
  // Long edge of the cropped photo at full size; a half-size development gives half that.
  const fullLongOut = Math.max(c.w * refW, c.h * ph.refH);
  const needFull = ph.kind === 'raw' && (!maxEdge || maxEdge > fullLongOut / 2);
  const fast = $('exDev').value === 'fast';
  const fuji = /\.raf$/i.test(ph.name);
  const mp = (refW * ph.refH) / 1e6;
  const profile = ph.kind !== 'raw' ? 'image' : `${fuji ? 'raf' : 'raw'}-${needFull ? (fast ? 'fast' : 'full') : 'half'}`;
  return { maxEdge, needFull, fast, profile, mp };
}

async function renderExport(job, plan) {
  const q = parseInt($('exQuality').value, 10) / 100;
  const ph = state.photo;
  let full;
  if (ph.kind === 'raw') {
    const cached = ph.full && (!ph.full.fast || ph.full.fast === plan.fast);
    job.begin('develop', plan.needFull
      ? (cached ? 'Using the full-size development…' : 'Developing the RAW at full size…')
      : 'Developing the RAW…');
    await nextFrame();
    full = plan.needFull ? await ensureFull(plan.fast) : await decodeRaw(ph.bytes.slice(0), { half: true });
  } else {
    job.begin('develop', 'Preparing…');
    full = ph.decoded;
  }
  if (plan.maxEdge) {
    const out = outputSize(state.params, full.width, full.height);
    const k = plan.maxEdge / Math.max(out.w, out.h);
    if (k < 1) full = fit(full, Math.round(Math.max(full.width, full.height) * k));
  }
  const out = outputSize(state.params, full.width, full.height);
  job.begin('render', `Rendering ${out.w} × ${out.h}…`);

  const m = frameMargins(state.params.frame, out.w, out.h);
  const canvas = document.createElement('canvas');
  canvas.width = out.w + m.l + m.r;
  canvas.height = out.h + m.t + m.b;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device cannot hold an image this large. Choose a smaller size.');
  await engine.renderTiles(full, state.src, state.params, ph.refH, (img, x, y) => ctx.putImageData(img, m.l + x, m.t + y),
    (f) => job.progress(f));
  drawFrame(ctx, state.params.frame, out.w, out.h, frameOpts());
  job.begin('encode', 'Encoding JPEG…');
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
  if (!blob) throw new Error('This device ran out of memory encoding the JPEG. Choose a smaller size.');
  requestRender();
  return blob;
}

async function deliver(blob, name, dest, job) {
  if (dest === 'host') {
    job.begin('save', 'Saving…');
    const res = await api('export?name=' + encodeURIComponent(name), { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
    return `Saved ${name} to ${(await res.json()).savedTo}.`;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return `Downloaded ${name} (${(blob.size / 1e6).toFixed(1)} MB).`;
}

async function doExport(dest) {
  if (exporting) return;
  exporting = true;
  [$('btnDownload'), $('btnSaveHost')].forEach((b) => { b.disabled = true; });
  const t0 = performance.now();
  try {
    if (state.video) {
      const msg = await state.video.export(state.params, dest, {
        dialog: dlg, bar: $('exBar'), status: $('exStatus'), time: $('exTime'), host: !!state.host, fmtTime,
        maxLong: parseInt($('exSize').value, 10) || 3840,
      }, `${state.video.item.name.replace(/\.[^.]+$/, '')}_film.mp4`);
      finishMessage(true, msg, state.video.item.name, t0);
    } else if (batchItems) {
      const items = batchItems;
      const batch = { index: 0, count: items.length, t0, perPhoto: null };
      let ok = 0;
      for (let i = 0; i < items.length; i++) {
        batch.index = i;
        const it = items[i];
        $('exStatus').textContent = `Photo ${i + 1} of ${items.length}: opening ${it.name}…`;
        if (!(await openPhoto(itemOf(it), { keepLibrary: true }))) continue;
        const plan = exportPlan();
        const job = new ExportJob(exportName(), plan.profile, plan.mp, batch);
        try {
          const blob = await renderExport(job, plan);
          await deliver(blob, exportName(), dest, job);
          const took = job.end(true);
          batch.perPhoto = batch.perPhoto ? (batch.perPhoto + took) / 2 : took;
          ok++;
        } catch (e) {
          job.end(false);
          console.error(e);
        }
        // Free the full-size development before the next photo.
        if (state.photo) state.photo.full = null;
      }
      finishMessage(ok === items.length, `Exported ${ok} of ${items.length} photos.`, `${items.length} photos`, t0);
    } else {
      const plan = exportPlan();
      const name = exportName();
      const job = new ExportJob(name, plan.profile, plan.mp, null);
      try {
        const blob = await renderExport(job, plan);
        const msg = await deliver(blob, name, dest, job);
        job.end(true);
        finishMessage(true, msg, name, t0);
      } catch (e) {
        job.end(false);
        throw e;
      }
    }
  } catch (e) {
    console.error(e);
    finishMessage(false, 'Export failed: ' + e.message, state.photo?.name || 'photo', t0);
  } finally {
    exporting = false;
    [$('btnDownload'), $('btnSaveHost')].forEach((b) => { b.disabled = false; });
  }
}
$('btnDownload').addEventListener('click', () => doExport('download'));
$('lutInput').innerHTML = LUT_INPUTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
$('btnLut').addEventListener('click', async () => {
  const input = $('lutInput').value;
  const st = STOCK_BY_ID[state.params.stock];
  const base = (state.video?.item.name || state.photo?.name || 'look').replace(/\.[^.]+$/, '');
  const name = `${base}_${(st?.name || 'film').replace(/[^\w]+/g, '')}_${input}.cube`;
  try {
    const text = makeCube(engine, state.params, input, 33, `${st?.name || 'Film'} (${input})`);
    requestRender();
    const blob = new Blob([text], { type: 'text/plain' });
    if (state.host) {
      const res = await api('export?name=' + encodeURIComponent(name), { method: 'POST', body: blob, headers: { 'Content-Type': 'text/plain' } });
      toast(`Saved ${name} to ${(await res.json()).savedTo}.`);
    } else {
      await deliver(blob, name, 'download', null);
      toast(`Downloaded ${name}.`);
    }
  } catch (e) {
    toast('Could not make the LUT: ' + e.message, true, 6000);
  }
});
$('btnSaveHost').addEventListener('click', () => doExport('host'));

// ---------------------------------------------------------------- video
async function loadBlob(item) {
  return item.file || await (await api('file?path=' + encodeURIComponent(item.path))).blob();
}

// A photo on the timeline: decoded once and turned into a plain picture.
async function photoForTimeline(item, blob) {
  const bytes = await blob.arrayBuffer();
  const d = fit(await decode(bytes, item.name, 'preview'), 2400);
  const c = document.createElement('canvas');
  c.width = d.width; c.height = d.height;
  const ctx = c.getContext('2d');
  if (d.source) ctx.drawImage(d.source, 0, 0, d.width, d.height);
  else if (d.kind === 'srgb8') ctx.putImageData(new ImageData(new Uint8ClampedArray(d.data.buffer, d.data.byteOffset, d.data.length), d.width, d.height), 0, 0);
  else {
    // RAW: scene light, exposed like the photo editor's auto start, to sRGB.
    const k = Math.pow(2, engine.baseline + autoExposure(d, engine.baseline)) / 65535;
    const out = ctx.createImageData(d.width, d.height);
    const enc = (v) => { v = v / (1 + v * 0.25) * 1.25; v = Math.min(1, v); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); };
    for (let i = 0, j = 0; i < d.data.length; i += 3, j += 4) {
      out.data[j] = enc(d.data[i] * k); out.data[j + 1] = enc(d.data[i + 1] * k); out.data[j + 2] = enc(d.data[i + 2] * k); out.data[j + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  }
  return c;
}

// A look for a clip seen for the first time: its middle frame, read like a photo.
function suggestForVideo(project, eraId) {
  const c = project.clips[0];
  if (!c) return;
  const w = 240, h = Math.max(2, Math.round(240 * c.height / c.width));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(c.kind === 'video' ? c.el : c.img, 0, 0, w, h);
  // A new look keeps the frame, titles and every effect switch the user set.
  const keep = pick(state.params, ['crop', 'angle', 'aspect', 'variation', 'titles', 'profile', 'format',
    'weave', 'flicker', 'dirt', 'opticalSound', 'cadence24', 'rollFlash', 'falloff', 'fringe', 'aged']);
  const res = suggest({ kind: 'srgb8', width: w, height: h, source: cv }, eraId, { keep, seed: engine.seed, video: true });
  // Log footage is read in its decoded form by the engine, so leave exposure alone.
  if (c.detected) res.params.exposure = 0;
  state.params = res.params;
  $('suggestReason').textContent = res.reason;
}

async function openVideo(item) {
  busy('Opening video…');
  try {
    closeVideo();
    if (state.zoom) setZoom(false);
    engine.release(state.src); state.src = null;
    engine.release(state.thumbSrc); state.thumbSrc = null;
    engine.setSeed(item.name);
    const project = new Project({ engine, canvas: view, load: loadBlob, decodePhoto: photoForTimeline });
    project.item = item;
    state.video = project;
    state.photo = null;
    await project.addClip(item);
    const saved = await loadEdit(item);
    // Bring back the rest of the film saved with this clip.
    const seq = saved?.sequence;
    if (seq?.length) {
      const first = project.clips[0];
      first.in = seq[0].in ?? 0; first.out = Math.min(seq[0].out ?? first.out, first.srcDuration);
      for (const e of seq.slice(1)) {
        if (!e.path || !state.host) continue;
        busy(`Adding ${e.name}…`);
        try {
          const c = await project.addClip({ name: e.name, path: e.path });
          project.trimClip(c.id, e.in ?? 0, e.out ?? c.out);
        } catch (err) { toast(`${e.name} is missing from the film: ${err.message}`, true, 5000); }
      }
    }
    if (saved) {
      delete saved.sequence;
      state.params = saved;
      $('suggestReason').textContent = '';
    } else {
      state.params = defaultParams(state.params.stock);
      suggestForVideo(project, currentEra());
    }
    resetHistory();
    $('timeline').hidden = false;
    state.timeline = new Timeline($('timeline'), project, {
      titles: () => (state.params.titles ||= []),
      onTitlesChanged: (final) => { requestRender(); if (final) { renderTitles(); commit(); } },
      onSelectTitle: (i) => showTitleCard(i),
      onChanged: () => { $('fileMeta').textContent = project.description; saveEdit(); },
    });
    project.on(() => { $('fileMeta').textContent = project.description; });
    $('fileName').textContent = item.name;
    $('fileMeta').textContent = project.description;
    $('viewer').classList.add('has-image');
    $('btnExport').disabled = false;
    for (const id of ['btnCompare', 'btnZoom']) $(id).disabled = true;
    syncAll();
    requestRender();
    if (window.matchMedia('(max-width: 860px)').matches) $('library').hidden = true;
  } catch (e) {
    console.error(e);
    closeVideo();
    toast(`Could not open ${item.name}: ${e.message}`, true, 7000);
  } finally {
    busy(null);
  }
}

// ---- assets: library clips and photos to add to the film
let assetDir = null;
async function openAssets(dir = assetDir ?? state.dir) {
  assetDir = dir;
  $('assets').hidden = false;
  const grid = $('assetGrid');
  grid.innerHTML = '';
  if (!state.host) { $('assetNote').textContent = 'Pick files from this computer.'; return; }
  try {
    const data = await (await api('list?dir=' + encodeURIComponent(dir))).json();
    const crumbs = $('assetCrumbs');
    crumbs.innerHTML = '';
    const parts = data.dir ? data.dir.split('/') : [];
    const mk = (label, target) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => openAssets(target));
      crumbs.appendChild(b);
    };
    mk(data.rootName || 'Photos', '');
    parts.forEach((p, i) => { const sp = document.createElement('span'); sp.textContent = '/'; crumbs.appendChild(sp); mk(p, parts.slice(0, i + 1).join('/')); });
    const inFilm = new Set(state.video?.clips.map((c) => c.path));
    for (const e of data.entries) {
      const b = document.createElement('button');
      b.className = 'lib-item' + (e.type === 'dir' ? ' dir' : '');
      if (e.type === 'dir') {
        b.innerHTML = `<span class="inner">${ICON_DIR}<span>${escapeHtml(e.name)}</span></span>`;
        b.addEventListener('click', () => openAssets(e.path));
      } else {
        const vid = isVideo(e.name);
        b.innerHTML = `<img loading="lazy" alt="" src="api/thumb?path=${encodeURIComponent(e.path)}&m=${e.mtime}">`
          + `<span class="badge${vid ? ' video' : ''}">${escapeHtml(e.name.split('.').pop().toUpperCase())}</span>`
          + `<span class="name">${escapeHtml(e.name.replace(/\.[^.]+$/, ''))}</span>`
          + (inFilm.has(e.path) ? '<span class="added">In film</span>' : '');
        const img = b.querySelector('img');
        img.addEventListener('error', () => { img.remove(); if (vid) videoThumb(e, b); });
        b.addEventListener('click', () => addAsset({ name: e.name, path: e.path, mtime: e.mtime }, b));
      }
      grid.appendChild(b);
    }
    $('assetNote').textContent = '';
  } catch (err) {
    $('assetNote').textContent = 'Could not list the library: ' + err.message;
  }
}

async function addAsset(item, tile) {
  const p = state.video;
  if (!p) return;
  const sel = state.timeline?.sel;
  const after = sel?.type === 'clip' ? p.clips.findIndex((c) => c.id === sel.id) + 1 : p.clips.length;
  busy(`Adding ${item.name}…`);
  try {
    const c = await p.addClip(item, after || p.clips.length);
    state.timeline.sel = { type: 'clip', id: c.id };
    if (!tile?.querySelector('.added')) tile?.insertAdjacentHTML('beforeend', '<span class="added">In film</span>');
    state.timeline.render();
    saveEdit();
  } catch (e) {
    toast(`Could not add ${item.name}: ${e.message}`, true, 6000);
  } finally {
    busy(null);
  }
}
view.addEventListener('click', () => {
  if (!state.video || state.cropMode) return;
  if (state.video.playing) state.video.pause(); else state.video.play();
});
$('btnAddClip').addEventListener('click', () => openAssets());
$('btnAssetsClose').addEventListener('click', () => { $('assets').hidden = true; });
$('assets').addEventListener('click', (e) => { if (e.target === $('assets')) $('assets').hidden = true; });
$('assetFile').addEventListener('change', async (e) => {
  for (const f of [...e.target.files]) await addAsset({ name: f.name, file: f, path: null });
  e.target.value = '';
});

// ---- video thumbnails for the library: made here from a frame, kept by the app
const thumbQueue = [];
let thumbBusy = false;
function videoThumb(entry, tile) {
  thumbQueue.push({ entry, tile });
  if (!thumbBusy) nextVideoThumb();
}
async function nextVideoThumb() {
  const job = thumbQueue.shift();
  if (!job) { thumbBusy = false; return; }
  thumbBusy = true;
  const { entry, tile } = job;
  const v = document.createElement('video');
  v.muted = true; v.preload = 'metadata'; v.playsInline = true;
  try {
    v.src = entry.file ? URL.createObjectURL(entry.file) : 'api/file?path=' + encodeURIComponent(entry.path);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; setTimeout(rej, 15000); });
    v.currentTime = Math.min(1, (v.duration || 2) / 3);
    await new Promise((res, rej) => { v.onseeked = res; v.onerror = rej; setTimeout(rej, 15000); });
    const c = document.createElement('canvas');
    const k = 320 / Math.max(v.videoWidth, v.videoHeight);
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    const url = URL.createObjectURL(blob);
    setTileImage(tile, url);
    if (entry.file) localThumbUrls.set(entry.key, url);
    else fetch('api/thumb?path=' + encodeURIComponent(entry.path), { method: 'PUT', body: blob }).catch(() => {});
  } catch { /* this device cannot decode the clip; the tile keeps its label */ }
  if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
  v.removeAttribute('src'); v.load();
  nextVideoThumb();
}

// ---------------------------------------------------------------- start
async function start() {
  buildStocks();
  buildEras();
  buildVideoControls();
  loadFonts();
  buildSliders();
  attachInfo();
  syncAll();
  resetHistory();
  try {
    const res = await fetch('api/info');
    if (res.ok) state.host = await res.json();
  } catch { state.host = null; }

  $('btnLibrary').hidden = false;
  setupSources();
  if (state.host) {
    $('btnSaveHost').hidden = false;
    $('btnSaveHost').textContent = state.host.saveLabel || 'Save';
    if (IN_APP) {
      // Inside the app's own web view: downloads go nowhere, so save to the phone.
      $('btnDownload').hidden = true;
      $('btnOpenLocal').hidden = true;
    }
    $('emptyHint').textContent = IN_APP
      ? 'Pick a photo or video from the library.'
      : `Pick a photo from the library on your ${state.host.deviceLabel || 'phone'}, or open one from this computer.`;
    const wide = window.matchMedia('(min-width: 861px)').matches;
    if (wide || IN_APP) { $('library').hidden = false; openDir(''); }
    loadRecipes();
  } else if (window.matchMedia('(min-width: 861px)').matches) {
    $('library').hidden = false;
    openDir('');
  }
  loadPresets();
}

window.addEventListener('resize', () => requestRender());
start();
