import { FilmEngine } from './engine.js';
import {
  STOCKS, STOCK_BY_ID, FAMILIES, BW_FILTERS, STOCK_LINKED,
  defaultParams, stockDefaults, paramsFromRecipe,
} from './stocks.js';
import { decode, decodeRaw, kindOf, fit, autoExposure } from './decode.js';
import { FRAMES, frameMargins, drawFrame, composeInto } from './frame.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const IN_APP = qs.get('app') === '1';

const state = {
  host: null,           // server info, or null when opened without the app
  dir: '',
  photo: null,          // { name, path, bytes, kind, decoded, refH, meta }
  src: null, thumbSrc: null,
  params: defaultParams(),
  compare: false,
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
function busy(text) {
  $('busy').hidden = !text;
  $('busyText').textContent = text || '';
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

// ---------------------------------------------------------------- rendering
let renderQueued = false;
function requestRender() {
  if (renderQueued || !state.src) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    drawView();
  });
}

function frameOpts(p = state.params) {
  const s = STOCK_BY_ID[p.stock];
  return { family: s.family, bw: !!s.bw, iso: s.iso || '', seed: engine.seed, frameNo: 1 + (engine.seed % 35), dust: p.dust || 0 };
}

function drawView() {
  const p = state.compare ? { ...defaultParams('neutral'), exposure: state.params.exposure, frame: 'none', grain: 0, halation: 0, bloom: 0, dust: 0 } : state.params;
  const canvas = engine.render(state.src, p, state.photo.refH);
  composeInto(view, canvas, p.frame, frameOpts(p));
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
    const p = { ...state.params, stock: s.id, ...stockDefaults(s.id), frame: 'none', bwFilter: 'none' };
    const img = engine.renderToImageData(state.thumbSrc, p, state.photo.refH);
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
  }
  // Restore the main view (thumbnail renders reuse the GL state).
  requestRender();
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
  grain: [
    { key: 'grain', label: 'Amount', min: 0, max: 2, step: 0.01, fmt: pct0 },
    { key: 'grainSize', label: 'Size', min: 0.5, max: 2.5, step: 0.01, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'grainColour', label: 'Colour grain', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'grainRough', label: 'Roughness', min: -0.5, max: 0.5, step: 0.01, fmt: pct },
  ],
  glow: [
    { key: 'halation', label: 'Halation', min: 0, max: 1.5, step: 0.01, fmt: pct0 },
    { key: 'bloom', label: 'Bloom', min: 0, max: 1, step: 0.01, fmt: pct0 },
    { key: 'glowThreshold', label: 'Threshold', min: -2, max: 2, step: 0.05, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} EV` },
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
      const input = el.querySelector('input');
      input.addEventListener('input', () => {
        setParam(s.key, parseFloat(input.value));
      });
      input.addEventListener('change', () => { scheduleThumbs(); saveEdit(); });
      el.querySelector('.top span').addEventListener('dblclick', () => {
        setParam(s.key, defaultFor(s.key), true);
        scheduleThumbs(); saveEdit();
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
  syncSlider(key);
  requestRender();
}

function syncSlider(key) {
  const el = document.querySelector(`.slider[data-key="${key}"]`);
  if (!el) return;
  const def = Object.values(SLIDERS).flat().find((s) => s.key === key);
  const v = state.params[key];
  el.querySelector('input').value = v;
  el.querySelector('.val').textContent = def.fmt(v);
  el.classList.toggle('changed', Math.abs(v - defaultFor(key)) > 1e-6);
}

function syncAll() {
  for (const s of Object.values(SLIDERS).flat()) syncSlider(s.key);
  document.querySelectorAll('.stock').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === state.params.stock)));
  const st = STOCK_BY_ID[state.params.stock];
  $('stockDesc').textContent = st ? st.desc : '';
  $('bwGroup').hidden = !st?.bw;
  document.querySelectorAll('#bwFilters button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === state.params.bwFilter)));
  document.querySelectorAll('#frameList button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === state.params.frame)));
}

function buildStocks() {
  const host = $('stockList');
  host.innerHTML = '';
  for (const fam of FAMILIES) {
    const sec = document.createElement('div');
    sec.className = 'family';
    sec.innerHTML = `<h3>${fam}</h3><div class="stocks"></div>`;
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

  const bw = $('bwFilters');
  for (const id of Object.keys(BW_FILTERS)) {
    const b = document.createElement('button');
    b.dataset.id = id;
    b.textContent = id === 'none' ? 'None' : id[0].toUpperCase() + id.slice(1);
    b.addEventListener('click', () => { state.params.bwFilter = id; syncAll(); requestRender(); saveEdit(); });
    bw.appendChild(b);
  }
  const fl = $('frameList');
  for (const f of FRAMES) {
    const b = document.createElement('button');
    b.dataset.id = f.id;
    b.textContent = f.label;
    b.addEventListener('click', () => { state.params.frame = f.id; syncAll(); requestRender(); saveEdit(); });
    fl.appendChild(b);
  }
}

function chooseStock(id) {
  const p = state.params;
  p.stock = id;
  const d = stockDefaults(id);
  for (const k of STOCK_LINKED) if (!(p.touched || []).includes(k)) p[k] = d[k];
  syncAll();
  requestRender();
  saveEdit();
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll('.tabs button').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  });
});

// ---------------------------------------------------------------- photos
function previewEdge() {
  const screen = Math.max(window.screen.width, window.screen.height) * Math.min(2, window.devicePixelRatio || 1);
  return Math.max(1400, Math.min(2560, Math.round(screen)));
}

async function openPhoto(item) {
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

    engine.release(state.src);
    engine.release(state.thumbSrc);
    engine.setSeed(item.name);
    state.src = engine.upload(preview);
    state.thumbSrc = engine.upload(small);
    const refH = decoded.full ? decoded.full.h : decoded.height;
    state.photo = { ...item, bytes, kind, decoded: kind === 'raw' ? null : decoded, refH, meta: decoded.meta || {}, previewImg: preview };
    const saved = await loadEdit(item);
    state.params = saved || defaultParams(state.params.stock);
    if (!saved && kind === 'raw') {
      // First open: nudge exposure towards a normal brightness, gently, so night shots stay dark.
      const ev = autoExposure(preview, engine.baseline);
      state.params.exposure = Math.round(Math.max(-1, Math.min(1, ev * 0.6)) * 20) / 20;
    }

    $('fileName').textContent = item.name;
    const m = state.photo.meta;
    $('fileMeta').textContent = [m.camera, m.focal, m.aperture, m.shutter, m.iso].filter(Boolean).join('  ');
    $('viewer').classList.add('has-image');
    $('btnExport').disabled = false;
    $('btnCompare').disabled = false;
    document.querySelectorAll('.lib-item').forEach((el) => el.classList.toggle('current', el.dataset.path === item.path));
    syncAll();
    drawView();
    scheduleThumbs(50);
    if (window.matchMedia('(max-width: 860px)').matches) $('library').hidden = true;
  } catch (e) {
    console.error(e);
    toast(`Could not open ${item.name}: ${e.message}`, true, 6000);
  } finally {
    busy(null);
  }
}

$('fileInput').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) openPhoto({ name: f.name, file: f, path: null });
  e.target.value = '';
});

// Drag and drop on desktop.
$('viewer').addEventListener('dragover', (e) => { e.preventDefault(); });
$('viewer').addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) openPhoto({ name: f.name, file: f, path: null });
});

// ---------------------------------------------------------------- edits
function editKey(item) { return item.path ? null : `filmlab:edit:${item.name}:${item.file?.size}`; }

async function loadEdit(item) {
  try {
    if (item.path && state.host) {
      const res = await fetch('api/edit?path=' + encodeURIComponent(item.path));
      if (res.ok) return { ...defaultParams(), ...(await res.json()) };
      return null;
    }
    const saved = store(editKey(item));
    return saved ? { ...defaultParams(), ...saved } : null;
  } catch { return null; }
}

let saveTimer;
function saveEdit() {
  if (!state.photo) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const item = state.photo;
    const body = JSON.stringify(state.params);
    try {
      if (item.path && state.host) {
        await api('edit?path=' + encodeURIComponent(item.path), { method: 'PUT', body, headers: { 'Content-Type': 'application/json' } });
      } else {
        store(editKey(item), state.params);
      }
    } catch (e) { console.warn('Could not save edit', e); }
  }, 600);
}

// ---------------------------------------------------------------- compare
function setCompare(on) {
  if (!state.src) return;
  state.compare = on;
  $('compareTag').hidden = !on;
  $('btnCompare').classList.toggle('active', on);
  requestRender();
}
const cmp = $('btnCompare');
cmp.addEventListener('pointerdown', () => setCompare(true));
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => cmp.addEventListener(ev, () => state.compare && setCompare(false)));
let holdTimer;
view.addEventListener('pointerdown', () => { holdTimer = setTimeout(() => setCompare(true), 280); });
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => view.addEventListener(ev, () => {
  clearTimeout(holdTimer);
  if (state.compare) setCompare(false);
}));
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type="text"]')) return;
  if (e.key === 'c' && !e.repeat) setCompare(true);
});
window.addEventListener('keyup', (e) => { if (e.key === 'c') setCompare(false); });

// ---------------------------------------------------------------- light
$('btnAuto').addEventListener('click', () => {
  if (!state.photo) return;
  const img = state.photo.previewImg;
  const ev = img.kind === 'linear16' ? autoExposure(img, engine.baseline) : 0;
  setParam('exposure', Math.round(ev * 20) / 20);
  scheduleThumbs(); saveEdit();
});
$('btnResetLight').addEventListener('click', () => {
  for (const s of SLIDERS.light) setParam(s.key, defaultFor(s.key));
  scheduleThumbs(); saveEdit();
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
      syncAll(); requestRender(); scheduleThumbs(); saveEdit();
      toast(`Applied ${r.name}`);
    });
    host.appendChild(b);
  }
  $('recipeGroup').hidden = state.recipes.length === 0;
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
      state.params = { ...defaultParams(), ...pr.params };
      syncAll(); requestRender(); scheduleThumbs(); saveEdit();
    });
    host.appendChild(b);
  });
}
$('btnSavePreset').addEventListener('click', async () => {
  const name = $('presetName').value.trim();
  if (!name) { $('presetName').focus(); return; }
  const existing = state.presets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
  const entry = { name, params: { ...state.params } };
  if (existing >= 0) state.presets[existing] = entry; else state.presets.push(entry);
  $('presetName').value = '';
  renderPresets();
  await savePresets();
  toast(`Saved “${name}”`);
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- library
const ICON_DIR = '<svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3z"/></svg>';

async function openDir(dir) {
  state.dir = dir;
  const grid = $('libGrid');
  grid.innerHTML = '';
  $('libNote').textContent = 'Loading…';
  try {
    const data = await (await api('list?dir=' + encodeURIComponent(dir))).json();
    const crumbs = $('crumbs');
    crumbs.innerHTML = '';
    const parts = data.dir ? data.dir.split('/') : [];
    const mk = (label, target) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => openDir(target));
      crumbs.appendChild(b);
    };
    mk(data.rootName || 'Photos', '');
    parts.forEach((p, i) => {
      const s = document.createElement('span'); s.textContent = '/'; crumbs.appendChild(s);
      mk(p, parts.slice(0, i + 1).join('/'));
    });
    for (const e of data.entries) {
      const b = document.createElement('button');
      b.className = 'lib-item' + (e.type === 'dir' ? ' dir' : '');
      b.dataset.path = e.path;
      if (e.type === 'dir') {
        b.innerHTML = `<span class="inner">${ICON_DIR}<span>${escapeHtml(e.name)}</span></span>`;
        b.addEventListener('click', () => openDir(e.path));
      } else {
        const ext = e.name.split('.').pop().toUpperCase();
        const raw = kindOf(e.name) === 'raw';
        b.innerHTML = `<img loading="lazy" alt="" src="api/thumb?path=${encodeURIComponent(e.path)}&m=${e.mtime}">`
          + `<span class="badge${raw ? ' raw' : ''}">${escapeHtml(ext)}</span>`
          + `<span class="name">${escapeHtml(e.name.replace(/\.[^.]+$/, ''))}</span>`;
        b.title = e.name;
        b.querySelector('img').addEventListener('error', (ev) => ev.target.remove());
        b.addEventListener('click', () => openPhoto({ name: e.name, path: e.path }));
        if (state.photo?.path === e.path) b.classList.add('current');
      }
      grid.appendChild(b);
    }
    const n = data.entries.filter((e) => e.type !== 'dir').length;
    $('libNote').textContent = n ? '' : (data.entries.length ? '' : 'No photos in this folder.');
    if (data.truncated) $('libNote').textContent = `Showing the newest ${n} photos.`;
  } catch (e) {
    $('libNote').textContent = 'Could not list photos: ' + e.message;
  }
}

$('btnLibrary').addEventListener('click', () => {
  const lib = $('library');
  lib.hidden = !lib.hidden;
  if (!lib.hidden && !$('libGrid').childElementCount) openDir(state.dir);
});
$('btnLibClose').addEventListener('click', () => { $('library').hidden = true; });

// ---------------------------------------------------------------- export
const dlg = $('exportDialog');
$('btnExport').addEventListener('click', () => {
  if (!exporting) {
    $('exStatus').textContent = state.photo.kind === 'raw'
      ? 'Full resolution develops the RAW again at full size, which can take a few minutes on a phone.'
        + (IN_APP ? ' You can leave the app: the notification shows how far it has got.' : '')
      : '';
    dlg.querySelector('.progress').hidden = true;
    $('exTime').textContent = '';
  }
  dlg.showModal();
});
$('exQuality').addEventListener('input', (e) => { $('exQOut').textContent = e.target.value; });

function exportName() {
  const base = state.photo.name.replace(/\.[^.]+$/, '');
  const stock = STOCK_BY_ID[state.params.stock]?.name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'film';
  return `${base}_${stock}.jpg`;
}

// ---- export progress
// LibRaw reports no progress while it develops, so that stage is estimated from
// how long earlier exports took on this device (seconds per megapixel), kept in
// localStorage. Until there is a measurement the bar runs without a percentage.
const STAGES = [
  // key, share of the bar (sums to 1)
  ['develop', 0.55], ['render', 0.25], ['encode', 0.15], ['save', 0.05],
];

function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

class ExportJob {
  constructor(name, profile, megapixels) {
    this.name = name;
    this.profile = profile;           // e.g. "raf-full", "raw-half", "image"
    this.mp = megapixels;
    this.rates = store('filmlab:exportRates') || {};
    this.t0 = performance.now();
    this.times = {};
    this.stage = null;
    this.fraction = 0;                // real progress inside the stage, when known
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
    this.label = label;
    this.update(true);
  }

  progress(f) { this.fraction = f; this.update(); }

  // Overall fraction 0..1, or null when it can't be estimated yet.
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
    return unknown ? null : left;
  }

  update(force) {
    const elapsed = (performance.now() - this.t0) / 1000;
    const f = this.overall();
    const left = this.remaining();
    const bar = $('exBar');
    const prog = dlg.querySelector('.progress');
    prog.classList.toggle('indeterminate', f == null);
    if (f != null) bar.style.width = `${Math.max(2, f * 100).toFixed(1)}%`;
    const pct = f == null ? '' : `${Math.round(f * 100)} %  ·  `;
    const eta = left == null ? 'first export at this size, timing it' : `about ${fmtTime(left)} left`;
    $('exStatus').textContent = this.label;
    $('exTime').textContent = `${pct}${fmtTime(elapsed)} so far  ·  ${eta}`;
    // Tell the app, which shows it in a notification (throttled to once a second).
    const now = performance.now();
    if (state.host && (force || now - this.lastSent > 1000)) {
      this.lastSent = now;
      fetch('api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: 'working', name: this.name, label: this.label,
          percent: f == null ? null : Math.round(f * 100),
          remaining: left == null ? null : Math.round(left),
        }),
      }).catch(() => {});
    }
  }

  finish(ok, message) {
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
      $('exBar').style.width = '100%';
    }
    dlg.querySelector('.progress').classList.remove('indeterminate');
    $('exStatus').textContent = message;
    $('exTime').textContent = `Took ${fmtTime((performance.now() - this.t0) / 1000)}.`;
    if (state.host) {
      fetch('api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: ok ? 'done' : 'failed', name: this.name, label: message }),
      }).catch(() => {});
    }
  }
}

let exporting = false;
async function renderExport(job) {
  const maxEdge = parseInt($('exSize').value, 10) || 0;
  const q = parseInt($('exQuality').value, 10) / 100;

  let full;
  const ph = state.photo;
  if (ph.kind === 'raw') {
    const halfLong = Math.max(ph.previewImg.width, ph.previewImg.height);
    const needFull = !maxEdge || maxEdge > halfLong * 1.9;
    job.begin('develop', needFull ? 'Developing the RAW at full size…' : 'Developing the RAW…');
    await nextFrame();
    full = await decodeRaw(ph.bytes.slice(0), { half: !needFull });
  } else {
    job.begin('develop', 'Preparing…');
    full = ph.decoded;
  }
  if (maxEdge) full = fit(full, maxEdge);
  job.begin('render', `Rendering ${full.width} × ${full.height}…`);

  const m = frameMargins(state.params.frame, full.width, full.height);
  const out = document.createElement('canvas');
  out.width = full.width + m.l + m.r;
  out.height = full.height + m.t + m.b;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('This device cannot hold an image this large. Choose a smaller size.');
  await engine.renderTiles(full, state.src, state.params, ph.refH, (img, x, y) => ctx.putImageData(img, m.l + x, m.t + y),
    (f) => job.progress(f));
  drawFrame(ctx, state.params.frame, full.width, full.height, frameOpts());
  job.begin('encode', 'Encoding JPEG…');
  const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', q));
  if (!blob) throw new Error('This device ran out of memory encoding the JPEG. Choose a smaller size.');
  requestRender();
  return blob;
}

function exportProfile() {
  const maxEdge = parseInt($('exSize').value, 10) || 0;
  const ph = state.photo;
  if (ph.kind !== 'raw') return { profile: 'image', mp: (ph.decoded.width * ph.decoded.height) / 1e6 };
  const halfLong = Math.max(ph.previewImg.width, ph.previewImg.height);
  const full = !maxEdge || maxEdge > halfLong * 1.9;
  const fuji = /\.raf$/i.test(ph.name);
  const refW = ph.refH * (ph.previewImg.width / ph.previewImg.height);
  const mp = (refW * ph.refH) / 1e6;
  return { profile: `${fuji ? 'raf' : 'raw'}-${full ? 'full' : 'half'}`, mp };
}

async function doExport(dest) {
  if (exporting) return;
  exporting = true;
  [$('btnDownload'), $('btnSaveHost')].forEach((b) => { b.disabled = true; });
  const name = exportName();
  const { profile, mp } = exportProfile();
  const job = new ExportJob(name, profile, mp);
  try {
    const blob = await renderExport(job);
    if (dest === 'host') {
      job.begin('save', 'Saving…');
      const res = await api('export?name=' + encodeURIComponent(name), { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
      const info = await res.json();
      job.finish(true, `Saved ${name} to ${info.savedTo}.`);
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      job.finish(true, `Downloaded ${name} (${(blob.size / 1e6).toFixed(1)} MB).`);
    }
  } catch (e) {
    console.error(e);
    job.finish(false, 'Export failed: ' + e.message);
  } finally {
    exporting = false;
    [$('btnDownload'), $('btnSaveHost')].forEach((b) => { b.disabled = false; });
  }
}
$('btnDownload').addEventListener('click', () => doExport('download'));
$('btnSaveHost').addEventListener('click', () => doExport('host'));

// ---------------------------------------------------------------- start
async function start() {
  buildStocks();
  buildSliders();
  syncAll();
  try {
    const res = await fetch('api/info');
    if (res.ok) state.host = await res.json();
  } catch { state.host = null; }

  if (state.host) {
    $('btnLibrary').hidden = false;
    $('btnSaveHost').hidden = false;
    $('btnSaveHost').textContent = state.host.saveLabel || 'Save';
    if (IN_APP) {
      // Inside the app's own web view: downloads go nowhere, so save to the phone.
      $('btnDownload').hidden = true;
      $('btnOpenLocal').hidden = true;
    }
    $('emptyHint').textContent = IN_APP
      ? 'Pick a photo from the library.'
      : `Pick a photo from the library on your ${state.host.deviceLabel || 'phone'}, or open one from this computer.`;
    const wide = window.matchMedia('(min-width: 861px)').matches;
    if (wide || IN_APP) { $('library').hidden = false; openDir(''); }
    loadRecipes();
  }
  loadPresets();
}

window.addEventListener('resize', () => requestRender());
start();
