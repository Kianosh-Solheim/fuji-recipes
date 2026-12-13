// The camera simulator: what each control does, and what the screen and viewfinder show.
import { MENU, QMENU, DEFAULTS } from './data.js';

export const W = 960, H = 640;           // screen canvas size (3:2 like the camera)
const SW = 1440, SH = 960;               // scene resolution, sharper when zoomed in

const SS = ['A', '4000', '2000', '1000', '500', '250', '125', '60', '30', '15', '8', '4', '2', '1', 'B', 'T'];
const ISO = ['A', '125', '160', '200', '400', '800', '1600', '3200', '6400', '12800'];
const EC = ['-3', '-2⅔', '-2⅓', '-2', '-1⅔', '-1⅓', '-1', '-⅔', '-⅓', '0', '+⅓', '+⅔', '+1', '+1⅓', '+1⅔', '+2', '+2⅓', '+2⅔', '+3', 'C'];
const AP = ['A', '2', '2.8', '4', '5.6', '8', '11', '16'];
const MF = ['0.1m', '0.2m', '0.3m', '0.5m', '0.7m', '1.5m', '2m', '3m', '5m', '10m', '∞'];
const FRAME_W = [0.045, 0.06, 0.075, 0.095, 0.12, 0.15];
const PLAY_ZOOM = [1, 2, 3, 4, 6, 8];
const ERF_MAG = [2.5, 4, 6];

// Where things are in the scene (fractions of the frame).
const FACE = { x: 0.55, y: 0.405, rx: 0.068, ry: 0.13 };
const EYES = [[0.515, 0.385], [0.585, 0.385]];
const inPerson = (x, y) =>
  ((x - FACE.x) / (FACE.rx * 1.25)) ** 2 + ((y - FACE.y) / (FACE.ry * 1.2)) ** 2 < 1 ||
  (x > 0.36 && x < 0.74 && y > 0.6);

export const SPECS = { SS, ISO, EC, AP, MF };

export function createSim() {
  const s = {
    power: true, focusMode: 'S', finder: 'EVF', panel: 'screen', screen: 'live',
    values: { ...DEFAULTS },
    menu: { tab: 1, item: 0, col: 'items' }, options: null,
    fx: 0.5, fy: 0.5, frameSize: 2,
    focused: false, focusedOn: 'bg', focusBox: null, zoom: false, erfMag: 0,
    shots: [], shotIdx: 0, playZoom: 0, pan: [0, 0],
    qIdx: 0, mfDist: 8, ss: 6, iso: 4, ec: 9, ap: 2, info: 0,
    flash: 0,
  };
  s.frameW = () => FRAME_W[s.frameSize];
  return s;
}

// ---------------------------------------------------------------- actions

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fnum = (s) => (AP[s.ap] === 'A' ? 2.8 : parseFloat(AP[s.ap]));

function blurs(s) {
  const k = 2 / fnum(s);
  if (s.focusMode === 'M') {
    const d = s.mfDist;
    return { pb: Math.min(14, Math.abs(d - 5) * 3.5) * k, bb: Math.min(20, (10 - d) * 2.4) * k };
  }
  return s.focusedOn === 'person' ? { pb: 0, bb: 18 * k } : { pb: 10 * k, bb: 0 };
}

function mfTarget(s) {
  s.focusedOn = s.mfDist === 5 ? 'person' : s.mfDist >= 9 ? 'bg' : 'none';
}

function autofocus(s) {
  const fe = s.values.faceEye;
  const face = fe.startsWith('FACE ON');
  let on, box;
  if (face || s.values.afMode === 'WIDE/TRACKING') {
    on = 'person';
    if (face && !fe.includes('EYE OFF')) {
      const eye = fe.includes('LEFT') ? EYES[0] : EYES[1];
      box = { x: eye[0], y: eye[1], w: 0.045 };
    } else box = { x: FACE.x, y: FACE.y, w: 0.15 };
  } else {
    const zone = s.values.afMode === 'ZONE';
    const r = zone ? s.frameW() * 1.3 : 0;
    on = inPerson(s.fx, s.fy) || (zone && (inPerson(s.fx - r, s.fy) || inPerson(s.fx + r, s.fy))) ? 'person' : 'bg';
    box = null;
  }
  s.focusedOn = on;
  s.focusBox = box;
  s.focused = true;
}

function takeShot(s) {
  const { pb, bb } = blurs(s);
  s.shots.push({ pb, bb, fx: s.focusBox?.x ?? s.fx, fy: s.focusBox?.y ?? s.fy, n: s.shots.length + 1, film: s.values.filmSim });
  s.shotIdx = s.shots.length - 1;
}

function itemOf(s) { return MENU[s.menu.tab].items[s.menu.item]; }

function cycle(list, cur, d) { const i = list.indexOf(cur); return list[(i + d + list.length) % list.length]; }

function findItem(key) {
  for (const t of MENU) for (const it of t.items) if (it.key === key) return it;
  return null;
}

/**
 * Do something with a control. Returns a short message to show, or null.
 * `later` is called if the screen changes by itself afterwards (e.g. photo review ending).
 */
export function dispatch(s, control, action, later) {
  if (!s.power && !(control === 'power')) {
    if (['focusmode', 'aperture', 'ssdial', 'isodial', 'ecdial'].includes(control)) { /* dials still turn */ }
    else return 'The camera is off. Turn it on with the ON/OFF switch around the shutter button.';
  }
  const sc = s.screen;
  switch (control) {
    case 'power':
      s.power = !s.power; s.screen = 'live'; s.zoom = false;
      return s.power ? 'Camera on' : 'Camera off';

    case 'focusmode':
      s.focusMode = action; s.focused = false; s.focusBox = null;
      if (action === 'M') { s.zoom = false; mfTarget(s); }
      else if (s.zoom && !(action === 'S' && s.values.afMode !== 'WIDE/TRACKING')) s.zoom = false;
      return { S: 'S: single AF. Focuses once on half-press, then locks.', C: 'C: continuous AF. Keeps focusing while you hold the shutter halfway.', M: 'M: manual focus with the control ring.' }[action];

    case 'ssdial': s.ss = clamp(s.ss + (action === 'cw' ? 1 : -1), 0, SS.length - 1); return `Shutter speed: ${fmtSS(SS[s.ss])}`;
    case 'isodial': s.iso = clamp(s.iso + (action === 'cw' ? 1 : -1), 0, ISO.length - 1); return `ISO: ${ISO[s.iso] === 'A' ? 'Auto' : ISO[s.iso]}`;
    case 'ecdial': s.ec = clamp(s.ec + (action === 'cw' ? 1 : -1), 0, EC.length - 1); return `Exposure compensation: ${EC[s.ec]}`;
    case 'aperture':
      s.ap = clamp(s.ap + (action === 'cw' ? 1 : -1), 0, AP.length - 1);
      return AP[s.ap] === 'A' ? 'Aperture: A (camera chooses)' : `Aperture: f/${AP[s.ap]}${s.ap <= 2 ? ': blurry background' : s.ap >= 5 ? ': more in focus front to back' : ''}`;

    case 'controlring':
      if (s.focusMode !== 'M') return 'In S or C the control ring does what you set in BUTTON/DIAL SETTING (STANDARD by default). Slide the focus mode selector to M to focus with it.';
      s.mfDist = clamp(s.mfDist + (action === 'cw' ? 1 : -1), 0, MF.length - 1);
      mfTarget(s);
      if (s.values.focusCheck === 'ON' && sc === 'live') s.zoom = true;
      return `Focus distance: ${MF[s.mfDist]}${s.focusedOn === 'person' ? ': the person is sharp' : ''}`;

    case 'lever':
      s.panel = 'finder';
      if (action === 'right') { s.finder = s.finder === 'EVF' ? 'OVF' : 'EVF'; return s.finder === 'OVF' ? 'Optical viewfinder' : 'Electronic viewfinder'; }
      if (s.finder === 'EVF') return 'Pushing toward the lens works in the optical viewfinder. Pull the lever away from the lens first.';
      s.finder = s.finder === 'OVF' ? 'ERF' : 'OVF';
      return s.finder === 'ERF' ? 'Electronic rangefinder: zoomed focus view in the corner' : 'Optical viewfinder';

    case 'eyepiece': s.panel = 'finder'; return 'Looking through the viewfinder';

    case 'shutter':
      if (action === 'half') {
        if (sc !== 'live') { s.screen = 'live'; s.playZoom = 0; return null; }
        if (s.focusMode === 'M') { const z = s.zoom; s.zoom = false; return z ? null : 'In M the camera doesn’t focus by itself. Turn the control ring.'; }
        autofocus(s);
        s.flash = performance.now();
        return s.focusedOn === 'person' ? 'Focused on the person' : 'Focused on the background';
      }
      if (sc === 'review') return null;
      if (sc !== 'live') s.screen = 'live';
      if (s.focusMode !== 'M' && (!s.focused || s.focusMode === 'C')) autofocus(s);
      takeShot(s);
      s.zoom = false;
      s.screen = 'review';
      setTimeout(() => { if (s.screen === 'review') { s.screen = 'live'; later?.(); } }, 1100);
      return 'Click! Photo taken';

    case 'q':
      if (sc === 'q') { s.screen = 'live'; return null; }
      if (sc === 'live') { s.screen = 'q'; s.zoom = false; return null; }
      return null;

    case 'play':
      if (sc === 'play') { s.screen = 'live'; s.playZoom = 0; return null; }
      s.screen = 'play'; s.zoom = false; s.playZoom = 0; s.pan = [0, 0];
      return s.shots.length ? null : 'No photos yet. Take one with the shutter button first.';

    case 'menuok': return menuOk(s);
    case 'dispback': return dispBack(s);
    case 'stick': return stick(s, action);
    case 'reardial': return rearDial(s, action);
    case 'frontdial': return frontDial(s, action);
    case 'fn1': case 'fn2': case 'ael': case 'drive':
      return 'Not simulated here yet. Ask Claude what it does on your camera.';
  }
  return null;
}

function menuOk(s) {
  switch (s.screen) {
    case 'live': s.screen = 'menu'; s.zoom = false; s.focused = false; return null;
    case 'menu': {
      if (s.menu.col === 'tabs') { s.menu.col = 'items'; return null; }
      const it = itemOf(s);
      if (it.act === 'focusSelect') {
        if (s.values.afMode === 'WIDE/TRACKING') return 'In WIDE/TRACKING the camera picks the spot. Choose SINGLE POINT or ZONE to place it yourself.';
        s.screen = 'focusSelect'; return null;
      }
      if (!it.opts) return 'This part of the menu isn’t simulated yet. Ask Claude about it.';
      s.options = { key: it.key, name: it.name, opts: it.opts, idx: Math.max(0, it.opts.indexOf(s.values[it.key])) };
      s.screen = 'options';
      return null;
    }
    case 'options': {
      const v = s.options.opts[s.options.idx];
      s.values[s.options.key] = v;
      s.screen = 'menu'; s.options = null;
      return `Set to ${v}`;
    }
    case 'focusSelect': s.screen = 'live'; return null;
    case 'q': s.screen = 'live'; return null;
  }
  return null;
}

function dispBack(s) {
  switch (s.screen) {
    case 'menu': s.screen = 'live'; return null;
    case 'options': s.screen = 'menu'; s.options = null; return null;
    case 'focusSelect': case 'q': s.screen = 'live'; return null;
    case 'play': if (s.playZoom) { s.playZoom = 0; s.pan = [0, 0]; } return null;
    case 'live':
      if (s.zoom) { s.zoom = false; return null; }
      s.info = (s.info + 1) % 3;
      return ['Full information', 'Less information', 'No information'][s.info];
  }
  return null;
}

function stick(s, dir) {
  const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], press: [0, 0] }[dir];
  switch (s.screen) {
    case 'menu': {
      const m = s.menu;
      if (dir === 'left') { m.col = 'tabs'; return null; }
      if (dir === 'right') return m.col === 'tabs' ? ((m.col = 'items'), null) : menuOk(s);
      if (dir === 'press') return menuOk(s);
      if (m.col === 'tabs') { m.tab = (m.tab + d[1] + MENU.length) % MENU.length; m.item = 0; }
      else m.item = (m.item + d[1] + MENU[m.tab].items.length) % MENU[m.tab].items.length;
      return null;
    }
    case 'options':
      if (dir === 'press' || dir === 'right') return menuOk(s);
      if (dir === 'left') return dispBack(s);
      s.options.idx = (s.options.idx + d[1] + s.options.opts.length) % s.options.opts.length;
      return null;
    case 'q':
      if (dir === 'press') return null;
      s.qIdx = (s.qIdx + d[0] + d[1] * 4 + 16) % 16;
      return null;
    case 'play':
      if (s.playZoom) { s.pan = [clamp(s.pan[0] + d[0] * 0.06, -0.5, 0.5), clamp(s.pan[1] + d[1] * 0.06, -0.5, 0.5)]; return null; }
      if (d[0] && s.shots.length) s.shotIdx = (s.shotIdx + d[0] + s.shots.length) % s.shots.length;
      return null;
    case 'live': case 'focusSelect': {
      if (s.values.afMode === 'WIDE/TRACKING' && s.focusMode !== 'M') {
        return 'In WIDE/TRACKING the camera picks the spot. Choose SINGLE POINT or ZONE in AF MODE to move it yourself.';
      }
      if (s.zoom && dir !== 'press') { // move the point while zoomed in
        s.fx = clamp(s.fx + d[0] * 0.03, 0.06, 0.94); s.fy = clamp(s.fy + d[1] * 0.045, 0.08, 0.92); s.focused = false; return null;
      }
      if (s.screen === 'live') { s.screen = 'focusSelect'; s.zoom = false; if (dir === 'press') return null; }
      if (dir === 'press') { s.fx = 0.5; s.fy = 0.5; s.focused = false; return 'Focus point back in the middle'; }
      const w = s.frameW();
      s.fx = clamp(s.fx + d[0] * 0.035, w / 2 + 0.02, 1 - w / 2 - 0.02);
      s.fy = clamp(s.fy + d[1] * 0.05, w * 0.75 + 0.03, 1 - w * 0.75 - 0.03);
      s.focused = false;
      return null;
    }
  }
  return null;
}

function rearDial(s, a) {
  const d = a === 'cw' ? 1 : -1;
  if (a === 'press') {
    if (s.panel === 'finder' && s.finder === 'ERF') { s.erfMag = (s.erfMag + 1) % ERF_MAG.length; return `Corner view: ×${ERF_MAG[s.erfMag]}`; }
    if (s.screen === 'play') {
      if (!s.shots.length) return null;
      s.playZoom = s.playZoom ? 0 : 3; s.pan = [0, 0];
      return s.playZoom ? 'Zoomed in on the focus point' : null;
    }
    if (s.screen === 'menu' || s.screen === 'options') return menuOk(s);
    if (s.screen === 'q') return null;
    if (s.screen === 'focusSelect') s.screen = 'live';
    const ok = s.focusMode === 'M' ||
      (s.focusMode === 'S' && ['SINGLE POINT', 'ALL'].includes(s.values.afMode) && s.values.preAF === 'OFF');
    if (!ok) {
      if (s.focusMode === 'C') return 'Focus zoom doesn’t work in C. Slide the focus mode selector to S or M.';
      if (s.values.preAF === 'ON') return 'Focus zoom doesn’t work with PRE-AF on. Turn it off in AF/MF SETTING.';
      return 'Focus zoom needs AF MODE set to SINGLE POINT (MENU/OK › AF/MF SETTING › AF MODE).';
    }
    s.zoom = !s.zoom;
    return s.zoom ? 'Focus check: zoomed in on the focus frame' : null;
  }
  switch (s.screen) {
    case 'menu': return stick(s, a === 'cw' ? 'down' : 'up');
    case 'options': return stick(s, a === 'cw' ? 'down' : 'up');
    case 'focusSelect': s.frameSize = clamp(s.frameSize + d, 0, FRAME_W.length - 1); s.focused = false; return `Focus frame size ${s.frameSize + 1} of ${FRAME_W.length}`;
    case 'q': {
      const key = QMENU[s.qIdx]; const it = findItem(key);
      if (it?.opts) s.values[key] = cycle(it.opts, s.values[key], d);
      return null;
    }
    case 'play':
      if (s.playZoom) { s.playZoom = clamp(s.playZoom + d, 1, PLAY_ZOOM.length - 1); return null; }
      if (s.shots.length) s.shotIdx = (s.shotIdx + d + s.shots.length) % s.shots.length;
      return null;
  }
  if (SS[s.ss] === 'T') { return 'With the dial on T, the rear dial sets the shutter speed.'; }
  return null;
}

function frontDial(s, a) {
  if (a === 'press') return 'Not simulated here yet.';
  const d = a === 'cw' ? 1 : -1;
  if (s.screen === 'menu') { s.menu.tab = (s.menu.tab + d + MENU.length) % MENU.length; s.menu.item = 0; return null; }
  if (s.screen === 'q') return rearDial(s, a);
  if (s.screen === 'play') return rearDial(s, a);
  if (EC[s.ec] === 'C') { s.ec = 9; return 'With the dial on C, the front dial sets exposure compensation.'; }
  return null;
}

const fmtSS = (v) => (v === 'A' ? 'A (auto)' : v === 'B' || v === 'T' ? v : +v >= 2 && v !== '1' ? `1/${v}` : `${v}s`);

// ---------------------------------------------------------------- scene drawing

let base = null;
const cache = new Map();

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function drawBackground() {
  const c = makeCanvas(SW, SH), g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, SH);
  sky.addColorStop(0, '#9fb7c9'); sky.addColorStop(0.55, '#d8c7a8'); sky.addColorStop(1, '#6b5a4a');
  g.fillStyle = sky; g.fillRect(0, 0, SW, SH);
  // Buildings
  const rnd = mulberry(7);
  let x = -20;
  while (x < SW) {
    const w = 120 + rnd() * 160, h = 380 + rnd() * 420;
    const tone = 70 + rnd() * 60;
    g.fillStyle = `rgb(${tone + 40},${tone + 20},${tone})`;
    g.fillRect(x, SH - h - 120, w, h + 120);
    g.fillStyle = 'rgba(255,224,160,0.85)';
    for (let wy = SH - h - 90; wy < SH - 180; wy += 54) {
      for (let wx = x + 16; wx < x + w - 30; wx += 36) {
        if (rnd() > 0.45) g.fillRect(wx, wy, 18, 28);
        else { g.fillStyle = 'rgba(40,40,50,0.7)'; g.fillRect(wx, wy, 18, 28); g.fillStyle = 'rgba(255,224,160,0.85)'; }
      }
    }
    x += w + 8;
  }
  // Street lights (bokeh when blurred)
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(255,${180 + rnd() * 60},${90 + rnd() * 60},0.95)`;
    g.beginPath(); g.arc(rnd() * SW, SH * 0.35 + rnd() * SH * 0.3, 6 + rnd() * 8, 0, 7); g.fill();
  }
  // Pavement
  g.fillStyle = '#5a4e44'; g.fillRect(0, SH - 120, SW, 120);
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3;
  for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(i * 140, SH - 120); g.lineTo(i * 180 - 200, SH); g.stroke(); }
  return c;
}

function drawPerson() {
  const c = makeCanvas(SW, SH), g = c.getContext('2d');
  const X = (f) => f * SW, Y = (f) => f * SH;
  // Coat
  g.fillStyle = '#2f4a4f';
  g.beginPath();
  g.moveTo(X(0.3), SH); g.quadraticCurveTo(X(0.34), Y(0.62), X(0.47), Y(0.585));
  g.lineTo(X(0.63), Y(0.585)); g.quadraticCurveTo(X(0.76), Y(0.62), X(0.8), SH); g.closePath(); g.fill();
  // Scarf
  g.fillStyle = '#b5523b';
  g.beginPath(); g.ellipse(X(0.55), Y(0.6), X(0.07), Y(0.04), 0, 0, 7); g.fill();
  // Neck
  g.fillStyle = '#d9a77f'; g.fillRect(X(0.525), Y(0.5), X(0.05), Y(0.08));
  // Hair back
  g.fillStyle = '#3a2618';
  g.beginPath(); g.ellipse(X(FACE.x), Y(FACE.y - 0.03), X(FACE.rx * 1.2), Y(FACE.ry * 1.12), 0, 0, 7); g.fill();
  // Face
  g.fillStyle = '#e8b892';
  g.beginPath(); g.ellipse(X(FACE.x), Y(FACE.y), X(FACE.rx), Y(FACE.ry), 0, 0, 7); g.fill();
  // Fringe
  g.fillStyle = '#3a2618';
  g.beginPath(); g.ellipse(X(FACE.x + 0.01), Y(FACE.y - 0.1), X(FACE.rx * 1.05), Y(0.05), -0.15, 0, 7); g.fill();
  // Eyes
  for (const [ex, ey] of EYES) {
    g.fillStyle = '#fbf7f2'; g.beginPath(); g.ellipse(X(ex), Y(ey), X(0.012), Y(0.011), 0, 0, 7); g.fill();
    g.fillStyle = '#4b6b3c'; g.beginPath(); g.arc(X(ex), Y(ey), X(0.0065), 0, 7); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.arc(X(ex), Y(ey), X(0.0033), 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(X(ex + 0.003), Y(ey - 0.004), X(0.0018), 0, 7); g.fill();
    // Lashes and brow
    g.strokeStyle = '#2a1a10'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(X(ex), Y(ey), X(0.013), Y(0.012), 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.lineWidth = 5; g.beginPath(); g.moveTo(X(ex - 0.016), Y(ey - 0.03)); g.quadraticCurveTo(X(ex), Y(ey - 0.04), X(ex + 0.016), Y(ey - 0.03)); g.stroke();
  }
  // Nose and mouth
  g.strokeStyle = '#b98463'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(X(0.553), Y(0.4)); g.lineTo(X(0.557), Y(0.46)); g.lineTo(X(0.546), Y(0.465)); g.stroke();
  g.strokeStyle = '#a0524a'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(X(0.53), Y(0.495)); g.quadraticCurveTo(X(0.55), Y(0.51), X(0.572), Y(0.494)); g.stroke();
  return c;
}

function blurred(src, px) {
  if (px < 0.5) return src;
  const c = makeCanvas(SW, SH), g = c.getContext('2d');
  g.filter = `blur(${px}px)`;
  g.drawImage(src, 0, 0);
  return c;
}

/** The scene with the person blurred by pb and the background by bb (pixels at screen size). */
export function scene(pb, bb) {
  if (!base) base = { bg: drawBackground(), person: drawPerson() };
  const key = `${pb.toFixed(0)}|${bb.toFixed(0)}`;
  let c = cache.get(key);
  if (c) return c;
  c = makeCanvas(SW, SH);
  const g = c.getContext('2d');
  const k = SW / W;
  g.drawImage(blurred(base.bg, Math.round(bb) * k), 0, 0);
  g.drawImage(blurred(base.person, Math.round(pb) * k), 0, 0);
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  cache.set(key, c);
  return c;
}

// Draws part of the scene, magnified `mag` times around (cx, cy), into the rectangle.
function drawZoomed(g, src, cx, cy, mag, dx, dy, dw, dh) {
  const sw = SW / mag, sh = SH / mag;
  const sx = clamp(cx * SW - sw / 2, 0, SW - sw), sy = clamp(cy * SH - sh / 2, 0, SH - sh);
  g.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  return { sx: sx / SW, sy: sy / SH, sw: sw / SW, sh: sh / SH };
}

// ---------------------------------------------------------------- screen rendering

const GREEN = '#58e07a', WHITE = '#f4f1ea', ACCENT = '#e0a458';
const font = (px, w = 600) => `${w} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

function text(g, t, x, y, { size = 22, color = WHITE, align = 'left', weight = 600, shadow = true } = {}) {
  g.font = font(size, weight); g.textAlign = align; g.textBaseline = 'middle';
  if (shadow) { g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillText(t, x + 1.5, y + 1.5); }
  g.fillStyle = color; g.fillText(t, x, y);
}

function frameRect(s, cx = s.fx, cy = s.fy, wf = s.frameW()) {
  const w = wf * W, h = wf * W; // square on screen
  return [cx * W - w / 2, cy * H - h / 2, w, h];
}

function drawFocusFrame(g, s, color) {
  const mode = s.values.afMode;
  g.lineWidth = 3; g.strokeStyle = color;
  if (mode === 'WIDE/TRACKING') {
    const m = 60, L = 40;
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
      g.beginPath(); g.moveTo(x + sx * L, y); g.lineTo(x, y); g.lineTo(x, y + sy * L); g.stroke();
    }
    return;
  }
  if (mode === 'ZONE') {
    const [x, y, w] = frameRect(s, s.fx, s.fy, s.frameW() * 2.6);
    g.strokeRect(x, y, w, w);
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.35)';
    for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(x + (w * i) / 3, y); g.lineTo(x + (w * i) / 3, y + w); g.moveTo(x, y + (w * i) / 3); g.lineTo(x + w, y + (w * i) / 3); g.stroke(); }
    return;
  }
  const [x, y, w, h] = frameRect(s);
  g.strokeRect(x, y, w, h);
}

function drawInfo(g, s, { minimal = false } = {}) {
  if (s.info === 2) return;
  const afLabel = s.focusMode === 'M' ? 'MF' : s.focusMode === 'C' ? 'AF-C' : 'AF-S';
  text(g, afLabel, 28, 34, { size: 24, color: s.focusMode === 'M' ? ACCENT : WHITE });
  if (s.info === 0 && !minimal) {
    text(g, s.values.filmSim.split('/')[0], 28, 70, { size: 18 });
    if (s.values.faceEye.startsWith('FACE ON')) text(g, 'FACE/EYE', 28, 100, { size: 16, color: '#bfe8ff' });
    text(g, s.values.quality, W - 28, 34, { size: 18, align: 'right' });
    text(g, '▮▮▮', W - 28, 64, { size: 18, align: 'right', color: '#9fe39f' });
  }
  const ss = SS[s.ss] === 'A' ? 'A' : fmtSS(SS[s.ss]);
  const ap = AP[s.ap] === 'A' ? 'F A' : `F${AP[s.ap]}`;
  const iso = ISO[s.iso] === 'A' ? 'ISO A' : `ISO ${ISO[s.iso]}`;
  text(g, `${ss}     ${ap}     ${EC[s.ec] === '0' ? '±0' : EC[s.ec]}     ${iso}`, W / 2, H - 30, { size: 24, align: 'center' });
}

function drawMFScale(g, s) {
  const x0 = 180, x1 = W - 180, y = H - 74;
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  MF.forEach((m, i) => {
    const x = x0 + ((x1 - x0) * i) / (MF.length - 1);
    g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x, y + 6); g.stroke();
    if (i % 2 === 0 || i === MF.length - 1) text(g, m, x, y - 20, { size: 13, align: 'center' });
  });
  const x = x0 + ((x1 - x0) * s.mfDist) / (MF.length - 1);
  g.fillStyle = s.focusedOn === 'person' ? GREEN : '#4aa8ff';
  g.fillRect(x - 3, y - 12, 6, 24);
}

function drawPeaking(g, s, zoomInfo) {
  // A coloured outline around the sharp edges, like FOCUS PEAK HIGHLIGHT.
  if (s.values.mfAssist !== 'FOCUS PEAK HIGHLIGHT' || s.focusMode !== 'M' || s.focusedOn !== 'person') return;
  const map = (x, y) => (zoomInfo ? [((x - zoomInfo.sx) / zoomInfo.sw) * W, ((y - zoomInfo.sy) / zoomInfo.sh) * H] : [x * W, y * H]);
  const sx = zoomInfo ? 1 / zoomInfo.sw : 1;
  g.strokeStyle = 'rgba(255,60,60,0.9)'; g.lineWidth = 2.5;
  const [cx, cy] = map(FACE.x, FACE.y);
  g.beginPath(); g.ellipse(cx, cy, FACE.rx * W * sx, FACE.ry * H * sx, 0, 0, 7); g.stroke();
  for (const [ex, ey] of EYES) { const [x, y] = map(ex, ey); g.beginPath(); g.ellipse(x, y, 0.013 * W * sx, 0.012 * H * sx, 0, 0, 7); g.stroke(); }
}

function renderLive(g, s) {
  const { pb, bb } = blurs(s);
  const src = scene(pb, bb);
  let zi = null;
  if (s.zoom) {
    const mag = 4;
    zi = drawZoomed(g, src, s.fx, s.fy, mag, 0, 0, W, H);
  } else g.drawImage(src, 0, 0, W, H);
  drawPeaking(g, s, zi);

  if (s.zoom) {
    // Zoom position indicator and the frame, magnified
    g.strokeStyle = s.focused ? GREEN : WHITE; g.lineWidth = 3;
    if (s.focusMode !== 'M') {
      const fw = s.frameW() * 4 * W;
      const cx = ((s.fx - zi.sx) / zi.sw) * W, cy = ((s.fy - zi.sy) / zi.sh) * H;
      g.strokeRect(cx - fw / 2, cy - fw / 2, fw, fw);
    }
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(W - 150, 20, 130, 87);
    g.strokeStyle = WHITE; g.lineWidth = 1.5; g.strokeRect(W - 150, 20, 130, 87);
    g.strokeRect(W - 150 + zi.sx * 130, 20 + zi.sy * 87, zi.sw * 130, zi.sh * 87);
    text(g, 'FOCUS CHECK  ×4', 28, 34, { size: 20, color: ACCENT });
    if (s.focusMode === 'M') drawMFScale(g, s);
    return;
  }

  // Face detection box
  const faceOn = s.values.faceEye.startsWith('FACE ON') && s.focusMode !== 'M';
  if (faceOn && !s.focused) {
    g.strokeStyle = WHITE; g.lineWidth = 2.5;
    g.strokeRect((FACE.x - 0.085) * W, (FACE.y - 0.15) * H, 0.17 * W, 0.3 * H);
  }
  if (s.focusMode !== 'M') {
    if (s.focused && s.focusBox) {
      g.strokeStyle = GREEN; g.lineWidth = 3;
      const b = s.focusBox;
      const [x, y, w] = frameRect(s, b.x, b.y, b.w);
      g.strokeRect(x, y, w, w);
    } else if (!faceOn || s.values.afMode !== 'WIDE/TRACKING') {
      drawFocusFrame(g, s, s.focused ? GREEN : WHITE);
    }
  } else {
    drawFocusFrame(g, s, 'rgba(255,255,255,0.6)');
    drawMFScale(g, s);
  }
  if (s.focused && s.focusMode !== 'M') text(g, '●', W / 2 - 200, H - 30, { size: 18, color: GREEN });
  drawInfo(g, s);
}

function renderFocusSelect(g, s) {
  const { pb, bb } = blurs(s);
  g.drawImage(scene(pb, bb), 0, 0, W, H);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, W, H);
  drawFocusFrame(g, s, ACCENT);
  // Arrows around the frame
  const w = (s.values.afMode === 'ZONE' ? 2.6 : 1) * s.frameW() * W;
  const cx = s.fx * W, cy = s.fy * H, o = w / 2 + 18;
  g.fillStyle = ACCENT;
  for (const [dx, dy, r] of [[0, -o, 0], [o, 0, 1], [0, o, 2], [-o, 0, 3]]) {
    g.save(); g.translate(cx + dx, cy + dy); g.rotate((r * Math.PI) / 2);
    g.beginPath(); g.moveTo(0, -9); g.lineTo(9, 5); g.lineTo(-9, 5); g.closePath(); g.fill(); g.restore();
  }
  // Size indicator
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, H - 64, W, 64);
  text(g, 'FOCUS AREA', 28, H - 32, { size: 20, color: ACCENT });
  text(g, 'SIZE', W / 2 + 60, H - 32, { size: 16, align: 'right' });
  for (let i = 0; i < 6; i++) {
    const r = 5 + i * 2.2;
    g.strokeStyle = WHITE; g.lineWidth = 2;
    g.fillStyle = i === s.frameSize ? ACCENT : 'transparent';
    g.beginPath(); g.rect(W / 2 + 80 + i * 40 - r, H - 32 - r, r * 2, r * 2); g.fill(); g.stroke();
  }
  text(g, 'OK  set', W - 28, H - 32, { size: 16, align: 'right' });
}

function renderMenu(g, s) {
  g.fillStyle = '#0d0d0f'; g.fillRect(0, 0, W, H);
  const tab = MENU[s.menu.tab];
  // Title
  g.fillStyle = '#1a1a1d'; g.fillRect(0, 0, W, 64);
  text(g, tab.name, 120, 32, { size: 24, shadow: false });
  const page = Math.floor(s.menu.item / 8), pages = Math.ceil(tab.items.length / 8);
  text(g, `${page + 1}/${pages}`, W - 24, 32, { size: 18, align: 'right', color: '#9a958c', shadow: false });
  // Tabs
  MENU.forEach((t, i) => {
    const y = 72 + i * 70;
    const sel = i === s.menu.tab;
    g.fillStyle = sel ? (s.menu.col === 'tabs' ? ACCENT : '#3a3631') : '#18181a';
    g.fillRect(10, y, 86, 62);
    text(g, t.short, 53, y + 31, { size: 22, align: 'center', color: sel && s.menu.col === 'tabs' ? '#1a1410' : WHITE, shadow: false });
  });
  // Items
  const rows = tab.items.slice(page * 8, page * 8 + 8);
  rows.forEach((it, r) => {
    const i = page * 8 + r, y = 72 + r * 62;
    const sel = i === s.menu.item;
    const active = sel && s.menu.col === 'items';
    g.fillStyle = active ? '#ece6da' : sel ? '#2a2724' : 'transparent';
    g.fillRect(108, y, W - 120, 56);
    const col = active ? '#141210' : WHITE;
    text(g, it.name, 126, y + 28, { size: 21, color: col, shadow: false });
    const v = it.key ? s.values[it.key] : it.act ? '›' : '';
    text(g, v, W - 28, y + 28, { size: 18, color: active ? '#5a5148' : '#a8a196', align: 'right', shadow: false });
  });
  // Scroll bar
  if (pages > 1) {
    g.fillStyle = '#2a2724'; g.fillRect(W - 8, 72, 4, 496);
    g.fillStyle = '#a8a196'; g.fillRect(W - 8, 72 + (496 * page) / pages, 4, 496 / pages);
  }
  // Help line
  g.fillStyle = '#1a1a1d'; g.fillRect(0, H - 64, W, 64);
  const it = tab.items[s.menu.item];
  const help = s.menu.col === 'tabs' ? '▲▼ choose a tab     ▶ enter     BACK exit' : (it.info || '◀ tabs     ▲▼ move     OK select     BACK exit');
  wrap(g, help, 24, H - 32, W - 48, 18, '#cfc8bc');
}

function wrap(g, t, x, y, maxW, size, color) {
  g.font = font(size, 500);
  const words = t.split(' '); const lines = []; let line = '';
  for (const w of words) { const test = line ? `${line} ${w}` : w; if (g.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; }
  lines.push(line);
  const lh = size * 1.25, y0 = y - ((lines.length - 1) * lh) / 2;
  lines.slice(0, 2).forEach((l, i) => text(g, l, x, y0 + i * lh, { size, color, weight: 500, shadow: false }));
}

function renderOptions(g, s) {
  renderMenu(g, s);
  const o = s.options;
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, W, H);
  const visible = 7, start = clamp(o.idx - 3, 0, Math.max(0, o.opts.length - visible));
  const bw = 520, bx = W - bw - 30, by = 90, rh = 58;
  g.fillStyle = '#1c1b1e'; g.fillRect(bx, by - 50, bw, Math.min(visible, o.opts.length) * rh + 64);
  text(g, o.name, bx + 18, by - 24, { size: 17, color: '#a8a196', shadow: false });
  o.opts.slice(start, start + visible).forEach((v, r) => {
    const i = start + r, y = by + r * rh;
    const sel = i === o.idx;
    g.fillStyle = sel ? '#ece6da' : 'transparent'; g.fillRect(bx + 6, y, bw - 12, rh - 6);
    text(g, v, bx + 24, y + (rh - 6) / 2, { size: 20, color: sel ? '#141210' : WHITE, shadow: false });
    if (s.values[o.key] === v) text(g, '✓', bx + bw - 30, y + (rh - 6) / 2, { size: 20, color: sel ? '#141210' : ACCENT, align: 'right', shadow: false });
  });
}

function renderQ(g, s) {
  const { pb, bb } = blurs(s);
  g.drawImage(scene(pb, bb), 0, 0, W, H);
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, W, H);
  const key = QMENU[s.qIdx], it = findItem(key);
  g.fillStyle = 'rgba(20,18,16,0.9)'; g.fillRect(0, 0, W, 60);
  text(g, `${it?.name || key}:  ${s.values[key]}`, 24, 30, { size: 20 });
  const tw = 214, th = 116, x0 = (W - tw * 4 - 18) / 2, y0 = 76;
  QMENU.forEach((k, i) => {
    const x = x0 + (i % 4) * (tw + 6), y = y0 + Math.floor(i / 4) * (th + 6);
    const sel = i === s.qIdx;
    g.fillStyle = sel ? 'rgba(224,164,88,0.95)' : 'rgba(40,36,32,0.85)'; g.fillRect(x, y, tw, th);
    const name = (findItem(k)?.name || k).replace(' SETTING', '').replace('/', '/​');
    wrapIn(g, name, x + 12, y + 28, tw - 24, 14, sel ? '#1a1410' : '#cfc8bc');
    const v = String(s.values[k]);
    text(g, v.length > 16 ? v.slice(0, 15) + '…' : v, x + 12, y + th - 30, { size: 19, color: sel ? '#1a1410' : WHITE, shadow: false });
  });
  text(g, 'Lever: choose     Rear dial: change     Q: close', W / 2, H - 28, { size: 17, align: 'center', color: '#cfc8bc' });
}

function wrapIn(g, t, x, y, maxW, size, color) {
  g.font = font(size, 600);
  const words = t.split(' '); let line = '', yy = y;
  for (const w of words) { const test = line ? `${line} ${w}` : w; if (g.measureText(test).width > maxW && line) { text(g, line, x, yy, { size, color, shadow: false }); yy += size * 1.3; line = w; } else line = test; }
  text(g, line, x, yy, { size, color, shadow: false });
}

function renderPlay(g, s) {
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const shot = s.shots[s.shotIdx];
  if (!shot) { text(g, 'NO IMAGE', W / 2, H / 2, { size: 28, align: 'center' }); text(g, '▶', 28, 34, { size: 22 }); return; }
  const src = scene(shot.pb, shot.bb);
  if (s.playZoom) {
    const mag = PLAY_ZOOM[s.playZoom];
    const zi = drawZoomed(g, src, shot.fx + s.pan[0] / mag * 2, shot.fy + s.pan[1] / mag * 2, mag, 0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(W - 150, H - 107, 130, 87);
    g.drawImage(src, W - 150, H - 107, 130, 87);
    g.strokeStyle = ACCENT; g.lineWidth = 2; g.strokeRect(W - 150 + zi.sx * 130, H - 107 + zi.sy * 87, zi.sw * 130, zi.sh * 87);
    text(g, `×${mag}`, 28, 34, { size: 22, color: ACCENT });
    return;
  }
  g.drawImage(src, 0, 0, W, H);
  text(g, '▶', 28, 34, { size: 22 });
  text(g, `100-${String(shot.n).padStart(4, '0')}`, W - 28, 34, { size: 20, align: 'right' });
  text(g, `${shot.n}/${s.shots.length}   ${shot.film.split('/')[0]}`, 28, H - 30, { size: 18 });
}

/** Draws the rear screen (or the electronic viewfinder, which shows the same). */
export function renderScreen(g, s) {
  g.save();
  if (!s.power) { g.fillStyle = '#050505'; g.fillRect(0, 0, W, H); g.restore(); return; }
  switch (s.screen) {
    case 'menu': renderMenu(g, s); break;
    case 'options': renderOptions(g, s); break;
    case 'q': renderQ(g, s); break;
    case 'play': renderPlay(g, s); break;
    case 'focusSelect': renderFocusSelect(g, s); break;
    case 'review': {
      const shot = s.shots[s.shots.length - 1];
      g.drawImage(scene(shot.pb, shot.bb), 0, 0, W, H);
      text(g, `100-${String(shot.n).padStart(4, '0')}`, W - 28, 34, { size: 20, align: 'right' });
      break;
    }
    default: renderLive(g, s);
  }
  // Brief flash of the green dot after half-press
  g.restore();
}

/** Draws the view through the eyepiece: EVF, optical viewfinder or optical + rangefinder corner. */
export function renderFinder(g, s) {
  if (!s.power && s.finder === 'EVF') { g.fillStyle = '#050505'; g.fillRect(0, 0, W, H); return; }
  if (s.finder === 'EVF') { renderScreen(g, s); return; }
  // Optical: real glass, everything looks sharp, and you see a bit beyond the frame.
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.drawImage(scene(0, 0), 0, 0, W, H);
  g.fillStyle = 'rgba(255,248,235,0.06)'; g.fillRect(0, 0, W, H);
  if (!s.power) return;
  // Bright frame lines show what the photo will contain
  const m = 34;
  g.strokeStyle = 'rgba(240,250,255,0.95)'; g.lineWidth = 2.5;
  g.strokeRect(m, m * 0.67, W - m * 2, H - m * 1.33);
  // Focus frame
  if (s.focusMode !== 'M') {
    const fx = m + s.fx * (W - 2 * m), fy = m * 0.67 + s.fy * (H - m * 1.33);
    const w = s.frameW() * W * 0.85;
    g.strokeStyle = s.focused ? GREEN : 'rgba(240,250,255,0.95)'; g.lineWidth = 3;
    g.strokeRect(fx - w / 2, fy - w / 2, w, w);
  }
  // Information along the bottom, as in the optical viewfinder
  const ss = SS[s.ss] === 'A' ? 'A' : fmtSS(SS[s.ss]);
  const ap = AP[s.ap] === 'A' ? 'F A' : `F${AP[s.ap]}`;
  text(g, `${s.focusMode === 'M' ? 'MF' : s.focusMode === 'C' ? 'AF-C' : 'AF-S'}    ${ss}    ${ap}    ISO ${ISO[s.iso]}`, W / 2, H - 46, { size: 22, align: 'center', color: '#dff3ff' });
  text(g, 'OVF', 24, 30, { size: 18, color: '#dff3ff' });
  if (s.finder === 'ERF') {
    const { pb, bb } = blurs(s);
    const mag = ERF_MAG[s.erfMag];
    const iw = W * 0.3, ih = iw * (H / W), ix = W - iw - 24, iy = H - ih - 90;
    g.fillStyle = '#000'; g.fillRect(ix - 3, iy - 3, iw + 6, ih + 6);
    const cx = s.focusBox?.x ?? s.fx, cy = s.focusBox?.y ?? s.fy;
    drawZoomed(g, scene(pb, bb), cx, cy, mag, ix, iy, iw, ih);
    g.strokeStyle = s.focused ? GREEN : '#dff3ff'; g.lineWidth = 2; g.strokeRect(ix, iy, iw, ih);
    text(g, `ERF ×${mag}`, ix + 10, iy + 18, { size: 15, color: '#dff3ff' });
  }
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
