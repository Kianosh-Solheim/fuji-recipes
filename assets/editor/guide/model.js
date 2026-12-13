// A simplified 3D X100VI built from basic shapes. Units are centimetres.
// Back of the camera faces +z, the lens points to -z, and +x is the grip side (right, seen from behind).
import * as THREE from './vendor/three.module.min.js';

const BODY_W = 12.8, BODY_H = 7.5, DEPTH = 3.1, BEVEL = 0.1;
export const BACK_Z = DEPTH / 2 + BEVEL, FRONT_Z = -BACK_Z;
const TOP_Y = BODY_H / 2;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function roundedShape(x0, y0, x1, y1, rTop, rBottom) {
  const s = new THREE.Shape();
  s.moveTo(x0 + rBottom, y0);
  s.lineTo(x1 - rBottom, y0);
  if (rBottom) s.quadraticCurveTo(x1, y0, x1, y0 + rBottom);
  s.lineTo(x1, y1 - rTop);
  if (rTop) s.quadraticCurveTo(x1, y1, x1 - rTop, y1);
  s.lineTo(x0 + rTop, y1);
  if (rTop) s.quadraticCurveTo(x0, y1, x0, y1 - rTop);
  s.lineTo(x0, y0 + rBottom);
  if (rBottom) s.quadraticCurveTo(x0, y0, x0 + rBottom, y0);
  return s;
}

function slab(shape, depth, mat) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 3, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return new THREE.Mesh(g, mat);
}

function ridgeTexture(color = '#bdbdbd', dark = '#6d6d6d', n = 90) {
  const t = canvasTex(1024, 32, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.fillStyle = dark;
    for (let i = 0; i < n; i++) g.fillRect((i * w) / n, 0, (w / n) * 0.42, h);
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function dialTopTexture(labels, { bg = '#c9c9c9', fg = '#222', inner = null, mark = null, size = 512 } = {}) {
  return canvasTex(size, size, (g, w) => {
    const c = w / 2;
    g.fillStyle = bg; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
    // brushed rings
    for (let r = c; r > 0; r -= 3) { g.strokeStyle = `rgba(255,255,255,${0.04 + ((r * 7) % 5) / 100})`; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    labels.forEach((l, i) => {
      const a = (i / labels.length) * Math.PI * 2 - Math.PI / 2;
      g.save(); g.translate(c + Math.cos(a) * c * 0.78, c + Math.sin(a) * c * 0.78); g.rotate(a + Math.PI / 2);
      g.font = `700 ${l.length > 3 ? 30 : 38}px system-ui, sans-serif`;
      g.fillStyle = l === 'A' || l === 'C' ? '#b8331f' : fg;
      g.fillText(l, 0, 0); g.restore();
    });
    if (inner) inner(g, c);
    if (mark) { g.fillStyle = '#b8331f'; g.beginPath(); g.arc(c, c * 0.12, 8, 0, 7); g.fill(); }
  });
}

function labelPlane(text, w, h, { color = '#e8e4dc', size = 64, weight = 700, bg = null } = {}) {
  const t = canvasTex(Math.round(w * 128), Math.round(h * 128), (g, cw, ch) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, cw, ch); }
    g.fillStyle = color; g.font = `${weight} ${size}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = text.split('\n');
    lines.forEach((l, i) => g.fillText(l, cw / 2, ch / 2 + (i - (lines.length - 1) / 2) * size * 1.1));
  });
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

/**
 * Builds the camera. Returns { group, parts, screenMesh, setScreen(canvas), anchors, animate }.
 * parts[id] is an Object3D whose meshes carry userData.control = id.
 */
export function buildCamera(screenCanvas) {
  const group = new THREE.Group();
  const parts = {};
  const anchors = {}; // where to point at each control (world space, before group transforms)

  const silver = new THREE.MeshStandardMaterial({ color: 0xc9c7c2, metalness: 0.85, roughness: 0.32 });
  const silverDark = new THREE.MeshStandardMaterial({ color: 0x9d9b96, metalness: 0.85, roughness: 0.4 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x1b1a19, metalness: 0, roughness: 0.92 });
  const black = new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0.3, roughness: 0.55 });
  const blackGloss = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.5, roughness: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1420, metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03 });

  function part(id, obj, anchor) {
    obj.traverse((o) => { if (o.isMesh) { o.userData.control = id; if (Array.isArray(o.material)) o.material = o.material.map((m) => m.clone());
      else if (o.material && !o.material.isMeshBasicMaterial) o.material = o.material.clone(); } });
    parts[id] = obj;
    anchors[id] = new THREE.Vector3(...anchor);
    group.add(obj);
    return obj;
  }

  // ---------------------------------------------------------------- body
  const x0 = -BODY_W / 2 + BEVEL, x1 = BODY_W / 2 - BEVEL;
  const top = slab(roundedShape(x0, 1.9, x1, TOP_Y - BEVEL, 0.75, 0), DEPTH, silver);
  const mid = slab(roundedShape(x0 + 0.02, -2.85, x1 - 0.02, 1.92, 0, 0), DEPTH - 0.06, leather);
  const bot = slab(roundedShape(x0, -TOP_Y + BEVEL, x1, -2.83, 0, 0.75), DEPTH, silver);
  group.add(top, mid, bot);
  // Thumb rest on the back
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 0.25), leather);
  thumb.position.set(5.4, 1.15, BACK_Z + 0.05);
  group.add(thumb);
  // Strap eyelets
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 20), silverDark);
    e.position.set(sx * (BODY_W / 2 + 0.2), 2.6, -0.3); e.rotation.y = Math.PI / 2;
    group.add(e);
  }
  // Brand-free nameplate on the front
  const plate = labelPlane('X100VI', 2.2, 0.45, { color: '#3a3936', size: 40 });
  plate.position.set(-4.4, 0.9, FRONT_Z - 0.002); plate.rotation.y = Math.PI;
  group.add(plate);

  // ---------------------------------------------------------------- lens (points to -z)
  const LX = 0.6, LY = -0.35;
  const cyl = (r, len, mat, z, seg = 64) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg, 1, false), mat);
    m.rotation.x = Math.PI / 2; m.position.set(LX, LY, z);
    return m;
  };
  group.add(cyl(2.45, 0.35, black, FRONT_Z - 0.17));
  const ctrlRing = cyl(2.38, 0.9, new THREE.MeshStandardMaterial({ map: ridgeTexture('#2a2a2a', '#101010', 120), metalness: 0.4, roughness: 0.6 }), FRONT_Z - 0.8);
  ctrlRing.material.map.repeat.set(1, 1);
  part('controlring', ctrlRing, [LX, LY + 2.4, FRONT_Z - 0.8]);

  const apTex = canvasTex(2048, 96, (g, w, h) => {
    g.fillStyle = '#c4c2bd'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2b2b'; g.font = '700 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['A', '2', '2.8', '4', '5.6', '8', '11', '16'].forEach((v, i) => {
      g.fillStyle = v === 'A' ? '#b8331f' : '#2b2b2b';
      g.fillText(v, w * 0.25 + i * 70, h / 2);
    });
  });
  apTex.wrapS = THREE.RepeatWrapping;
  const apRing = new THREE.Group();
  const apMesh = cyl(2.4, 0.75, new THREE.MeshStandardMaterial({ map: apTex, metalness: 0.75, roughness: 0.35 }), 0);
  apMesh.position.set(0, 0, 0);
  apRing.add(apMesh);
  for (const a of [0.6, Math.PI + 0.6]) { // the two tabs
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.55), silver);
    tab.position.set(Math.cos(a) * 2.5, Math.sin(a) * 2.5, 0); tab.rotation.z = a;
    apRing.add(tab);
  }
  apRing.position.set(LX, LY, FRONT_Z - 1.65);
  part('aperture', apRing, [LX, LY + 2.5, FRONT_Z - 1.65]);

  const front = new THREE.Group();
  front.add(cyl(2.3, 0.5, silver, 0));
  front.children[0].position.set(0, 0, 0);
  front.position.set(LX, LY, FRONT_Z - 2.28);
  part('frontring', front, [LX, LY + 2.3, FRONT_Z - 2.28]);
  // Glass
  const g1 = new THREE.Mesh(new THREE.CircleGeometry(1.95, 64), glass);
  g1.position.set(LX, LY, FRONT_Z - 2.5); g1.rotation.y = Math.PI;
  const inner = new THREE.Mesh(new THREE.RingGeometry(1.95, 2.25, 64), black);
  inner.position.set(LX, LY, FRONT_Z - 2.52); inner.rotation.y = Math.PI;
  const lensText = labelPlane('23mm  1:2', 1.6, 0.3, { color: '#d8d8d8', size: 34 });
  lensText.position.set(LX, LY + 2.08, FRONT_Z - 2.51); lensText.rotation.y = Math.PI;
  group.add(g1, inner, lensText);

  // ---------------------------------------------------------------- front details
  const vfw = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.45), glass);
  vfw.position.set(-4.4, 2.35, FRONT_Z - 0.01); vfw.rotation.y = Math.PI;
  const vfFrame = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.75, 0.08), black);
  vfFrame.position.set(-4.4, 2.35, FRONT_Z + 0.02);
  const vfGroup = new THREE.Group(); vfGroup.add(vfFrame, vfw);
  part('vfwindow', vfGroup, [-4.4, 2.35, FRONT_Z]);

  const flash = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 0.06), new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.2, metalness: 0.1 }));
  flash.position.set(-2.1, 2.95, FRONT_Z - 0.02);
  part('flash', flash, [-2.1, 2.95, FRONT_Z]);

  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.2, emissive: 0x2a1000 }));
  lamp.position.set(2.9, 2.75, FRONT_Z - 0.01); lamp.rotation.y = Math.PI;
  part('aflamp', lamp, [2.9, 2.75, FRONT_Z]);

  // Viewfinder selector lever with Fn2 in the middle
  const lever = new THREE.Group();
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.32, 0.22), silver);
  arm.position.set(0.55, 0, 0);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 32), silverDark);
  hub.rotation.x = Math.PI / 2;
  lever.add(arm, hub);
  lever.position.set(4.3, 1.55, FRONT_Z - 0.12);
  part('lever', lever, [5.2, 1.55, FRONT_Z - 0.15]);
  const fn2 = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 32), black);
  fn2.rotation.x = Math.PI / 2; fn2.position.set(4.3, 1.55, FRONT_Z - 0.26);
  part('fn2', fn2, [4.3, 1.55, FRONT_Z - 0.3]);

  // Front command dial (wheel peeking out at the front, top right seen from behind)
  const fd = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.32, 48), new THREE.MeshStandardMaterial({ map: ridgeTexture('#2c2c2c', '#0e0e0e', 40), metalness: 0.5, roughness: 0.5 }));
  fd.position.set(5.25, 3.0, FRONT_Z + 0.35);
  part('frontdial', fd, [5.25, 3.0, FRONT_Z - 0.25]);

  // ---------------------------------------------------------------- top plate
  // Shutter speed dial with the ISO dial in its outer ring
  const ssLabels = ['A', '4000', '2000', '1000', '500', '250', '125', '60', '30', '15', '8', '4', '2', '1', 'B', 'T'];
  const ssGroup = new THREE.Group();
  const ssTop = dialTopTexture(ssLabels, {
    inner: (g, c) => {
      g.fillStyle = '#111'; g.beginPath(); g.roundRect(c - 60, c + c * 0.32, 120, 54, 8); g.fill();
      g.fillStyle = '#eee'; g.font = '700 30px system-ui'; g.fillText('ISO', c, c + c * 0.32 + 27);
    },
  });
  const ssDial = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.55, 72),
    [new THREE.MeshStandardMaterial({ map: ridgeTexture('#c9c9c9', '#8a8a8a', 72), metalness: 0.85, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ map: ssTop, metalness: 0.6, roughness: 0.35 }), silver]);
  ssDial.position.y = 0.38;
  ssGroup.add(ssDial);
  ssGroup.position.set(2.5, TOP_Y, -0.05);
  part('ssdial', ssGroup, [2.5, TOP_Y + 0.7, 0.4]);
  const isoRing = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.2, 72), new THREE.MeshStandardMaterial({ map: ridgeTexture('#a9a9a9', '#5e5e5e', 90), metalness: 0.85, roughness: 0.35 }));
  isoRing.position.set(2.5, TOP_Y + 0.12, -0.05);
  part('isodial', isoRing, [3.6, TOP_Y + 0.2, -0.05]);

  // Shutter button with the ON/OFF collar
  const collar = new THREE.Group();
  const collarRing = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.22, 48), silverDark);
  const collarTab = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.35), silverDark);
  collarTab.position.set(0.62, 0, 0.25);
  collar.add(collarRing, collarTab);
  collar.position.set(4.6, TOP_Y + 0.1, -0.85);
  part('power', collar, [5.25, TOP_Y + 0.2, -0.6]);
  const shutter = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.32, 48), silver);
  shutter.position.set(4.6, TOP_Y + 0.25, -0.85);
  part('shutter', shutter, [4.6, TOP_Y + 0.42, -0.85]);

  const fn1 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 32), black);
  fn1.position.set(4.05, TOP_Y + 0.07, 0.3);
  part('fn1', fn1, [4.05, TOP_Y + 0.15, 0.3]);

  const ecLabels = ['0', '+1', '+2', '+3', 'C', '-3', '-2', '-1'];
  const ecTop = dialTopTexture(ecLabels.flatMap((l) => [l, '·', '·']).map((l) => l), { size: 512 });
  const ec = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.48, 64),
    [new THREE.MeshStandardMaterial({ map: ridgeTexture('#c9c9c9', '#8a8a8a', 56), metalness: 0.85, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ map: ecTop, metalness: 0.6, roughness: 0.35 }), silver]);
  ec.position.set(5.25, TOP_Y + 0.24, 0.95);
  part('ecdial', ec, [5.25, TOP_Y + 0.5, 0.95]);

  // Hot shoe
  const shoe = new THREE.Group();
  const shoeBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 1.9), blackGloss);
  const rail1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 1.9), silverDark);
  const rail2 = rail1.clone(); rail1.position.x = -0.9; rail2.position.x = 0.9;
  rail1.position.y = rail2.position.y = 0.1;
  shoe.add(shoeBase, rail1, rail2);
  shoe.position.set(-0.9, TOP_Y + 0.06, 0);
  part('hotshoe', shoe, [-0.9, TOP_Y + 0.2, 0]);

  // ---------------------------------------------------------------- back
  const lcdBezel = new THREE.Mesh(new THREE.BoxGeometry(7.0, 4.75, 0.2), blackGloss);
  lcdBezel.position.set(-1.65, -0.75, BACK_Z + 0.08);
  group.add(lcdBezel);
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(6.45, 4.3), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  lcd.position.set(-1.65, -0.75, BACK_Z + 0.185);
  part('lcd', lcd, [-1.65, -0.75, BACK_Z + 0.2]);
  lcd.material = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });

  const eye = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.35, 0.35), black);
  const eyeGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.9), glass);
  eyeGlass.position.z = 0.18;
  eye.add(cup, eyeGlass);
  eye.position.set(-4.55, 2.6, BACK_Z + 0.15);
  part('eyepiece', eye, [-4.55, 2.6, BACK_Z + 0.35]);

  const sensor = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.3), blackGloss);
  sensor.position.set(-3.3, 2.6, BACK_Z + 0.01);
  part('eyesensor', sensor, [-3.3, 2.6, BACK_Z + 0.02]);

  const diopter = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 32), black);
  diopter.rotation.x = Math.PI / 2; diopter.position.set(-5.85, 2.6, BACK_Z + 0.08);
  part('diopter', diopter, [-5.85, 2.6, BACK_Z + 0.2]);

  const button = (id, x, y, label, r = 0.33, labelPos = 'below') => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 32), black);
    b.rotation.x = Math.PI / 2; b.position.set(x, y, BACK_Z + 0.07);
    part(id, b, [x, y, BACK_Z + 0.16]);
    if (label) {
      const lp = labelPlane(label, 1.6, 0.42, { size: 38 });
      lp.position.set(x + (labelPos === 'left' ? -1.05 : 0), y + (labelPos === 'below' ? -r - 0.25 : labelPos === 'above' ? r + 0.25 : 0), BACK_Z + 0.006);
      group.add(lp);
    }
    return b;
  };
  button('drive', 1.0, 2.7, 'DRIVE / DEL', 0.32, 'below');
  button('ael', 3.05, 2.7, 'AEL/AFL', 0.32, 'below');
  button('play', 2.55, 0.85, 'PLAY', 0.3, 'left');
  button('q', 5.55, 1.45, 'Q', 0.3, 'left');
  button('menuok', 3.55, -1.65, 'MENU/OK', 0.42, 'below');
  button('dispback', 3.55, -2.9, 'DISP/BACK', 0.32, 'left');

  // Rear command dial in the top right corner
  const rd = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.34, 48), new THREE.MeshStandardMaterial({ map: ridgeTexture('#2c2c2c', '#0e0e0e', 40), metalness: 0.5, roughness: 0.5 }));
  rd.position.set(5.2, 3.05, BACK_Z - 0.3);
  part('reardial', rd, [5.2, 3.05, BACK_Z + 0.35]);

  const ind = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), new THREE.MeshStandardMaterial({ color: 0x1a3a1a, emissive: 0x0a3a0a }));
  ind.position.set(6.05, 2.35, BACK_Z + 0.01);
  part('lamp', ind, [6.05, 2.35, BACK_Z + 0.02]);

  // Focus stick
  const stick = new THREE.Group();
  const stickBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.12, 32), blackGloss);
  stickBase.rotation.x = Math.PI / 2;
  const stickTop = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.3, 24), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.85 }));
  stickTop.rotation.x = Math.PI / 2; stickTop.position.z = 0.18;
  stick.add(stickBase, stickTop);
  stick.position.set(3.75, -0.25, BACK_Z + 0.05);
  part('stick', stick, [3.75, -0.25, BACK_Z + 0.35]);

  // ---------------------------------------------------------------- sides and bottom
  // Focus mode selector on the left side: a slot with S, C, M and a sliding knob
  const fm = new THREE.Group();
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.5), blackGloss);
  const knob = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.42, 0.44), silver);
  knob.position.x = -0.1; knob.name = 'knob';
  fm.add(slot, knob);
  ['S', 'C', 'M'].forEach((l, i) => {
    const lp = labelPlane(l, 0.42, 0.42, { size: 52 });
    lp.position.set(-0.07, 0.55 - i * 0.55, -0.55); lp.rotation.y = -Math.PI / 2;
    fm.add(lp);
  });
  fm.position.set(-BODY_W / 2 - 0.08, -0.1, -0.45);
  part('focusmode', fm, [-BODY_W / 2 - 0.3, -0.1, -0.45]);

  const ports = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 1.6), leather);
  ports.position.set(BODY_W / 2 + 0.06, -0.6, 0.2);
  part('ports', ports, [BODY_W / 2 + 0.2, -0.6, 0.2]);

  const door = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.05, 2.2), silverDark);
  door.position.set(3.4, -TOP_Y - BEVEL - 0.01, 0);
  part('battery', door, [3.4, -TOP_Y - 0.2, 0]);
  const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.05, 24), blackGloss);
  tripod.position.set(-1.0, -TOP_Y - BEVEL - 0.01, 0);
  part('tripod', tripod, [-1.0, -TOP_Y - 0.2, 0]);

  // ---------------------------------------------------------------- moving parts
  const anim = { lever: 0, leverT: 0, fm: 0, fmT: 0, press: {} };
  const FM_Y = { S: 0.55, C: 0, M: -0.55 };
  let fmY = FM_Y.S;

  function setState(s) {
    // Dials turn to their values
    ssDial.rotation.y = (s.ss / ssLabels.length) * Math.PI * 2;
    isoRing.rotation.y = s.iso * 0.25;
    ec.rotation.y = -(s.ec - 9) * (Math.PI * 2 / 24) ;
    apRing.rotation.z = (s.ap - 2) * 0.22;
    ctrlRing.rotation.y = s.mfDist * 0.25;
    fmY = FM_Y[s.focusMode];
    collar.rotation.y = s.power ? -0.5 : 0;
    screenTex.needsUpdate = true;
  }

  function press(id, action) {
    anim.press[id] = { t: performance.now(), action };
    if (id === 'lever') anim.leverT = action === 'left' ? 0.45 : -0.45;
  }

  function animate(now) {
    knob.position.y += (fmY - knob.position.y) * 0.25;
    anim.lever += (anim.leverT - anim.lever) * 0.3;
    if (Math.abs(anim.lever - anim.leverT) < 0.02) anim.leverT = 0;
    lever.rotation.z = anim.lever;
    for (const [id, p] of Object.entries(anim.press)) {
      const k = Math.max(0, 1 - (now - p.t) / 250);
      const o = parts[id];
      if (!o) continue;
      if (!o.userData.base) o.userData.base = o.position.clone();
      const b = o.userData.base;
      o.position.copy(b);
      if (k === 0) { delete anim.press[id]; continue; }
      const d = Math.sin(k * Math.PI) * 0.08;
      if (['menuok', 'dispback', 'q', 'play', 'drive', 'ael'].includes(id)) o.position.z = b.z - d;
      else if (id === 'shutter') o.position.y = b.y - d * (p.action === 'full' ? 1.6 : 0.8);
      else if (id === 'fn1') o.position.y = b.y - d;
      else if (id === 'fn2') o.position.z = b.z + d;
      else if (id === 'stick') {
        const dir = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] }[p.action];
        if (dir) { o.position.x = b.x + dir[0] * d; o.position.y = b.y + dir[1] * d; } else o.position.z = b.z - d;
      } else if (id === 'reardial' || id === 'frontdial') {
        if (p.action === 'press') o.position.z = b.z + (id === 'reardial' ? -d : d);
        else o.rotation.y += (p.action === 'cw' ? -1 : 1) * 0.04 * k;
      }
    }
  }

  return { group, parts, anchors, screenTex, setState, press, animate };
}
