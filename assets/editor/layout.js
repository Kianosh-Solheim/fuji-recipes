// Phone and desktop layouts for the editor.
//
// Phone (narrow screens): the photo gets the screen, the six tools sit in a dock
// at the bottom, and each tool shows its sliders as a row of chips with one
// large slider for the chosen setting.
//
// Desktop (wide screens): a menu bar with keyboard shortcuts, every setting in
// one scrolling inspector with collapsible sections, number fields beside the
// sliders, a histogram, a filmstrip under the photo and a status bar.
//
// This file only rearranges the page; it drives the editor through its own
// buttons and inputs, so app.js keeps all the editing logic.

const $ = (id) => document.getElementById(id);
const narrow = matchMedia('(max-width: 860px)');
const store = {
  get(k, d) { try { const v = localStorage.getItem('filmlab.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('filmlab.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const PANES = { film: 'Film', light: 'Light', grain: 'Grain', glow: 'Glow', crop: 'Crop', frame: 'Frame' };
const tabButton = (id) => document.querySelector(`.tabs button[data-tab="${id}"]`);
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

function setMode() {
  const phone = narrow.matches;
  document.body.classList.toggle('phone', phone);
  document.body.classList.toggle('desk', !phone);
  if (!phone) applyCollapsed();
}

// ---------------------------------------------------------------- phone: chips + one slider
const chosen = store.get('chosenSlider', {});

function buildChips(pane) {
  let row = pane.querySelector(':scope > .chiprow');
  const sliders = [...pane.querySelectorAll('.slider')];
  if (!sliders.length) { row?.remove(); return; }
  if (!row) {
    row = document.createElement('div');
    row.className = 'chiprow';
    row.setAttribute('role', 'tablist');
    row.setAttribute('aria-label', PANES[pane.dataset.pane] + ' settings');
    pane.prepend(row);
  }
  const id = pane.dataset.pane;
  let on = sliders.find((s) => s.dataset.key === chosen[id]) || sliders[0];
  row.innerHTML = '';
  for (const s of sliders) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('role', 'tab');
    b.textContent = s.querySelector('.top span')?.textContent || s.dataset.key;
    b.dataset.key = s.dataset.key;
    b.addEventListener('click', () => {
      chosen[id] = s.dataset.key; store.set('chosenSlider', chosen);
      showChosen(pane);
      b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    row.appendChild(b);
  }
  if (on) chosen[id] = chosen[id] || on.dataset.key;
  showChosen(pane);
}

function showChosen(pane) {
  const key = chosen[pane.dataset.pane];
  const sliders = [...pane.querySelectorAll('.slider')];
  const target = sliders.find((s) => s.dataset.key === key) || sliders[0];
  sliders.forEach((s) => s.classList.toggle('on', s === target));
  pane.querySelectorAll('.chiprow .chip').forEach((c) => {
    const s = sliders.find((x) => x.dataset.key === c.dataset.key);
    c.setAttribute('aria-selected', String(s === target));
    c.classList.toggle('changed', !!s?.classList.contains('changed'));
  });
}

function refreshChips() { document.querySelectorAll('[data-pane]').forEach((p) => showChosen(p)); }

// Double-tap (or double-click) a slider to put it back to its starting value.
document.addEventListener('dblclick', (e) => {
  const input = e.target.closest?.('.slider input[type="range"]');
  if (!input) return;
  input.closest('.slider').querySelector('.top span')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
});

// ---------------------------------------------------------------- desktop: sections
const collapsed = store.get('collapsed', { grain: true, glow: true, crop: true, frame: true });

function buildSectionHeads() {
  document.querySelectorAll('.tab-body > section[data-pane]').forEach((pane) => {
    if (pane.querySelector(':scope > .sec-head')) return;
    const id = pane.dataset.pane;
    const h = document.createElement('button');
    h.type = 'button';
    h.className = 'sec-head';
    h.innerHTML = `<span class="arrow" aria-hidden="true"></span><span class="name">${PANES[id]}</span><span class="sum"></span>`;
    h.addEventListener('click', () => setCollapsed(id, !collapsed[id]));
    pane.prepend(h);
  });
}

function setCollapsed(id, value) {
  collapsed[id] = value;
  store.set('collapsed', collapsed);
  // Crop works as a mode: opening its section starts cropping, closing it ends it.
  if (id === 'crop' && document.body.classList.contains('desk')) {
    tabButton(value ? 'film' : 'crop')?.click();
  }
  applyCollapsed();
}

function applyCollapsed() {
  document.querySelectorAll('.tab-body > section[data-pane]').forEach((pane) => {
    const c = !!collapsed[pane.dataset.pane];
    pane.classList.toggle('collapsed', c);
    pane.querySelector(':scope > .sec-head')?.setAttribute('aria-expanded', String(!c));
  });
}

// Short summaries on the section headers, e.g. the chosen stock or "3 changed".
function updateSummaries() {
  document.querySelectorAll('.tab-body > section[data-pane]').forEach((pane) => {
    const sum = pane.querySelector(':scope > .sec-head .sum');
    if (!sum) return;
    let text = '';
    if (pane.dataset.pane === 'film') {
      text = document.querySelector('.stock[aria-pressed="true"] .label')?.firstChild?.textContent?.trim() || '';
    } else {
      const n = pane.querySelectorAll('.slider.changed').length;
      text = n ? `${n} changed` : '';
    }
    if (sum.textContent !== text) sum.textContent = text;
  });
}

// ---------------------------------------------------------------- desktop: number fields
// Values typed in the field are in the units the slider shows. Most sliders show
// hundredths (a value of 0.35 shows as 35); these show their raw value.
const RAW_UNITS = new Set(['exposure', 'highlights', 'shadows', 'grainSize', 'glowThreshold', 'angle']);

document.addEventListener('click', (e) => {
  const val = e.target.closest?.('body.desk .slider .val');
  if (!val || val.querySelector('input')) return;
  const slider = val.closest('.slider');
  const range = slider.querySelector('input[type="range"]');
  const shown = val.textContent;
  const num = parseFloat(shown.replace(/[^\d.+-]/g, ''));
  if (Number.isNaN(num)) return; // e.g. a position shown as "Top"
  const field = document.createElement('input');
  field.type = 'text';
  field.inputMode = 'decimal';
  field.className = 'val-edit';
  field.value = String(num);
  field.setAttribute('aria-label', (slider.querySelector('.top span')?.textContent || '') + ' value');
  val.textContent = '';
  val.appendChild(field);
  field.select();
  let done = false;
  const finish = (apply) => {
    if (done) return; done = true;
    const n = parseFloat(field.value.replace(',', '.'));
    field.remove();
    val.textContent = shown;
    if (!apply || Number.isNaN(n)) return;
    const v = RAW_UNITS.has(slider.dataset.key) ? n : n / 100;
    range.value = String(Math.min(+range.max, Math.max(+range.min, v)));
    fire(range, 'input'); fire(range, 'change');
  };
  field.addEventListener('keydown', (k) => {
    if (k.key === 'Enter') finish(true);
    if (k.key === 'Escape') finish(false);
    k.stopPropagation();
  });
  field.addEventListener('blur', () => finish(true));
});

// ---------------------------------------------------------------- desktop: menu bar
const MENUS = [
  ['File', [
    ['Open…', 'Ctrl O', () => $('fileInput').click()],
    ['Show library', 'Ctrl L', () => { const b = $('btnLibrary'); if (!b.hidden) b.click(); }, () => !$('btnLibrary').hidden],
    ['Export…', 'Ctrl E', () => $('btnExport').click(), () => !$('btnExport').disabled],
  ]],
  ['Edit', [
    ['Undo', 'Ctrl Z', () => $('btnUndo').click(), () => !$('btnUndo').disabled],
    ['Redo', 'Ctrl Shift Z', () => $('btnRedo').click(), () => !$('btnRedo').disabled],
  ]],
  ['View', [
    ['1:1 zoom', 'Z', () => $('btnZoom').click(), () => !$('btnZoom').disabled],
    ['Before / after', 'C', () => $('btnCompare').click(), () => !$('btnCompare').disabled],
    ['Crop and straighten', 'R', () => setCollapsed('crop', !collapsed.crop)],
    ['Expand all settings', '', () => { Object.keys(PANES).filter((k) => k !== 'crop').forEach((k) => { collapsed[k] = false; }); store.set('collapsed', collapsed); applyCollapsed(); }],
    ['Collapse all settings', '', () => { Object.keys(PANES).forEach((k) => { if (k !== 'crop') collapsed[k] = true; }); store.set('collapsed', collapsed); applyCollapsed(); }],
  ]],
  ['Look', [
    ['Suggest a look', '', () => { setCollapsed('film', false); $('btnSuggest').click(); }],
    ['Save this look…', '', () => { setCollapsed('film', false); $('presetName').focus(); }],
    ['New dust and edges', '', () => $('btnShuffle').click()],
  ]],
  ['Help', [
    ['Keyboard shortcuts', '?', () => showShortcuts()],
  ]],
];

function buildMenuBar() {
  const bar = document.createElement('nav');
  bar.className = 'menubar';
  bar.setAttribute('aria-label', 'Menu bar');
  let open = null;
  const close = () => { open?.classList.remove('open'); open?.querySelector('.menu-btn')?.setAttribute('aria-expanded', 'false'); open = null; };
  for (const [name, items] of MENUS) {
    const wrap = document.createElement('div');
    wrap.className = 'menu';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-btn';
    btn.textContent = name;
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    const list = document.createElement('div');
    list.className = 'menu-list';
    list.setAttribute('role', 'menu');
    for (const [label, keys, run, enabled] of items) {
      const it = document.createElement('button');
      it.type = 'button';
      it.setAttribute('role', 'menuitem');
      it.innerHTML = `<span>${label}</span><kbd>${keys}</kbd>`;
      it.addEventListener('click', () => { close(); run(); });
      it._enabled = enabled;
      list.appendChild(it);
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const was = open === wrap;
      close();
      if (was) return;
      list.querySelectorAll('[role="menuitem"]').forEach((it) => { it.disabled = it._enabled ? !it._enabled() : false; });
      wrap.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); open = wrap;
    });
    btn.addEventListener('mouseenter', () => { if (open && open !== wrap) btn.click(); });
    wrap.append(btn, list);
    bar.appendChild(wrap);
  }
  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.body.prepend(bar);
}

function showShortcuts() {
  let d = $('shortcutDialog');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'shortcutDialog';
    const rows = [
      ['Ctrl O', 'Open a photo'], ['Ctrl E', 'Export'], ['Ctrl L', 'Show library'],
      ['Ctrl Z / Ctrl Shift Z', 'Undo / redo'], ['Z', '1:1 zoom'], ['Hold C', 'Before / after'],
      ['R', 'Crop and straighten'], ['Double-click a slider', 'Reset it'], ['Click a value', 'Type an exact number'],
    ];
    d.innerHTML = `<form method="dialog" class="export"><h2>Keyboard shortcuts</h2><dl class="keys">${rows.map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join('')}</dl><div class="row end"><button class="btn primary">Close</button></div></form>`;
    document.body.appendChild(d);
  }
  d.showModal();
}

window.addEventListener('keydown', (e) => {
  if (!document.body.classList.contains('desk')) return;
  if (e.target.matches('input, select, textarea')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (ctrl && k === 'o') { e.preventDefault(); $('fileInput').click(); }
  else if (ctrl && k === 'e') { e.preventDefault(); if (!$('btnExport').disabled) $('btnExport').click(); }
  else if (ctrl && k === 'l') { e.preventDefault(); if (!$('btnLibrary').hidden) $('btnLibrary').click(); }
  else if (!ctrl && k === 'r' && !e.repeat) setCollapsed('crop', !collapsed.crop);
  else if (!ctrl && e.key === '?') showShortcuts();
});

// ---------------------------------------------------------------- desktop: histogram, filmstrip, status bar
function buildDeskExtras() {
  const hist = document.createElement('div');
  hist.className = 'histo';
  hist.innerHTML = '<canvas width="300" height="70" role="img" aria-label="Histogram of the edited photo"></canvas>';
  $('panel').insertBefore(hist, $('panel').querySelector('.tab-body'));

  const strip = document.createElement('div');
  strip.className = 'filmstrip';
  strip.setAttribute('aria-label', 'Photos in this folder');
  strip.hidden = true;
  $('viewer').after(strip);

  const status = document.createElement('footer');
  status.className = 'statusbar';
  status.innerHTML = '<span id="stSize"></span><span id="stStock"></span><span id="stZoom"></span><span class="grow"></span><span>Z 1:1 · hold C compare · R crop · ? shortcuts</span>';
  document.body.appendChild(status);

  // The filmstrip mirrors the library's photos; clicks go to the library's own tiles.
  const mirror = () => {
    strip.innerHTML = '';
    for (const item of $('libGrid').querySelectorAll('.lib-item:not(.dir)')) {
      const b = item.cloneNode(true);
      b.removeAttribute('id');
      b.addEventListener('click', () => item.click());
      strip.appendChild(b);
    }
    strip.hidden = !strip.childElementCount;
  };
  new MutationObserver(mirror).observe($('libGrid'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

function drawHistogram() {
  const c = document.querySelector('.histo canvas');
  const view = $('view');
  if (!c || !view.width || !$('viewer').classList.contains('has-image')) return;
  const s = document.createElement('canvas');
  s.width = 160; s.height = Math.max(1, Math.round(160 * view.height / view.width));
  const sx = s.getContext('2d', { willReadFrequently: true });
  sx.drawImage(view, 0, 0, s.width, s.height);
  const px = sx.getImageData(0, 0, s.width, s.height).data;
  const bins = [new Float32Array(64), new Float32Array(64), new Float32Array(64)];
  for (let i = 0; i < px.length; i += 4) for (let ch = 0; ch < 3; ch++) bins[ch][px[i + ch] >> 2]++;
  const max = Math.max(...bins.flatMap((b) => [...b].slice(1, 63))) || 1;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  ['rgba(220,80,60,.55)', 'rgba(110,190,100,.5)', 'rgba(90,130,230,.55)'].forEach((col, ch) => {
    g.fillStyle = col;
    g.beginPath(); g.moveTo(0, c.height);
    for (let i = 0; i < 64; i++) g.lineTo(i / 63 * c.width, c.height - Math.min(1, bins[ch][i] / max) * (c.height - 4));
    g.lineTo(c.width, c.height); g.closePath(); g.fill();
  });
  g.globalCompositeOperation = 'source-over';
}

function updateStatus() {
  const size = $('fileMeta')?.textContent || '';
  $('stSize').textContent = size;
  $('stStock').textContent = document.querySelector('.stock[aria-pressed="true"] .label')?.firstChild?.textContent?.trim() || '';
  $('stZoom').textContent = $('viewer').classList.contains('zooming') ? '1:1' : 'Fit';
}

// ---------------------------------------------------------------- phone: gesture hint
function buildHint() {
  const hint = document.createElement('div');
  hint.className = 'gesture-hint';
  hint.textContent = 'Hold the photo to compare · double-tap to zoom';
  hint.hidden = store.get('hintSeen', false);
  $('viewer').appendChild(hint);
  $('view').addEventListener('pointerdown', () => { hint.hidden = true; store.set('hintSeen', true); }, { once: true });
}

// ---------------------------------------------------------------- start
buildMenuBar();
buildSectionHeads();
buildDeskExtras();
buildHint();
document.querySelectorAll('[data-pane]').forEach((pane) => {
  buildChips(pane);
  // Some panes rebuild their sliders (video vs photo): rebuild the chips then.
  new MutationObserver((m) => {
    if (m.some((r) => [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1 && (n.matches('.slider') || n.querySelector?.('.slider'))))) buildChips(pane);
  }).observe(pane, { childList: true, subtree: true });
});
// The "changed" marks on chips and section summaries follow edits, undo and new photos.
document.addEventListener('input', () => requestAnimationFrame(() => { refreshChips(); updateSummaries(); }));
setInterval(() => {
  if (document.hidden) return;
  refreshChips(); updateSummaries();
  if (document.body.classList.contains('desk')) { drawHistogram(); updateStatus(); }
}, 700);
narrow.addEventListener('change', setMode);
setMode();
// On a computer with the phone's library available, show it beside the photo.
if (!narrow.matches) {
  const lib = $('btnLibrary');
  const tryOpen = () => { if (!lib.hidden && $('library').hidden) lib.click(); };
  setTimeout(tryOpen, 600);
}
