// Camera guide: wires the 3D model, the simulated screen and the lessons together.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { CONTROLS, LESSONS, VIEWS } from './data.js';
import { createSim, dispatch, renderScreen, renderFinder, W, H } from './sim.js';
import { buildCamera } from './model.js';

const $ = (id) => document.getElementById(id);
let sim = createSim();

// ---------------------------------------------------------------- 3D scene
const canvas3d = $('three');
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas: canvas3d, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene3 = new THREE.Scene();
scene3.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 200);
camera.position.set(...VIEWS.back.pos);
const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(6, 12, 10); scene3.add(key);
const rim = new THREE.DirectionalLight(0xffe6c8, 0.7); rim.position.set(-8, 4, -10); scene3.add(rim);
scene3.add(new THREE.HemisphereLight(0xffffff, 0x222018, 0.5));

const screenCanvas = document.createElement('canvas');
screenCanvas.width = W; screenCanvas.height = H;
const sctx = screenCanvas.getContext('2d');
const cam = buildCamera(screenCanvas);
scene3.add(cam.group);

const controls = new OrbitControls(camera, canvas3d);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 9; controls.maxDistance = 45; controls.enablePan = false;
controls.target.set(...VIEWS.back.target);

function resize() {
  const r = stage.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  // Keep the whole camera in view on narrow screens
  camera.fov = camera.aspect < 1 ? 32 / Math.max(0.62, camera.aspect) : 32;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

// Smoothly move to a named view
let tween = null;
function goView(name) {
  const v = VIEWS[name]; if (!v) return;
  tween = { from: camera.position.clone(), to: new THREE.Vector3(...v.pos), tf: controls.target.clone(), tt: new THREE.Vector3(...v.target), t0: performance.now() };
  document.querySelectorAll('.views button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views button').forEach((b) => b.addEventListener('click', () => goView(b.dataset.view)));

// ---------------------------------------------------------------- picking
const ray = new THREE.Raycaster();
let downAt = null;
canvas3d.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
canvas3d.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 8) return;
  const r = canvas3d.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObject(cam.group, true).find((h) => h.object.userData.control);
  if (hit) select(hit.object.userData.control);
});

// ---------------------------------------------------------------- highlight
let highlighted = null;
function highlight(id) {
  highlighted = id;
  $('pin').hidden = !id;
  if (id) $('pin').querySelector('.tag').textContent = CONTROLS[id]?.name || id;
}
const tmp = new THREE.Vector3();
function updatePin(now) {
  // Glow on the highlighted part
  for (const [id, obj] of Object.entries(cam.parts)) {
    const on = id === highlighted;
    obj.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m, i) => {
        if (!('emissive' in m)) return;
        const k = 'e' + i;
        if (!o.userData[k]) o.userData[k] = m.emissive.clone();
        if (on) m.emissive.setRGB(0.9, 0.55, 0.15).multiplyScalar(0.25 + 0.25 * Math.sin(now / 180));
        else m.emissive.copy(o.userData[k]);
      });
    });
  }
  if (!highlighted) return;
  const a = cam.anchors[highlighted];
  tmp.copy(a).project(camera);
  const r = stage.getBoundingClientRect();
  const pin = $('pin');
  pin.style.left = `${((tmp.x + 1) / 2) * r.width}px`;
  pin.style.top = `${((1 - tmp.y) / 2) * r.height}px`;
  // Dashed if the part is hidden behind the body from here
  ray.set(camera.position, a.clone().sub(camera.position).normalize());
  const hit = ray.intersectObject(cam.group, true)[0];
  const hidden = hit && hit.distance < camera.position.distanceTo(a) - 0.6 && hit.object.userData.control !== highlighted;
  pin.classList.toggle('hidden-side', !!hidden);
}

// ---------------------------------------------------------------- screen
const screenOut = $('screen').getContext('2d');
function draw() {
  renderScreen(sctx, sim);
  cam.setState(sim);
  if (sim.panel === 'finder') renderFinder(screenOut, sim);
  else screenOut.drawImage(screenCanvas, 0, 0);
  $('tabScreen').classList.toggle('on', sim.panel !== 'finder');
  $('tabFinder').classList.toggle('on', sim.panel === 'finder');
  $('modeLabel').textContent = sim.panel === 'finder'
    ? { EVF: 'Electronic viewfinder', OVF: 'Optical viewfinder', ERF: 'Optical + rangefinder corner' }[sim.finder]
    : 'Rear screen';
}
$('tabScreen').onclick = () => { sim.panel = 'screen'; draw(); };
$('tabFinder').onclick = () => { sim.panel = 'finder'; draw(); checkStep(); };

let toastTimer;
function toast(msg) {
  const t = $('toast');
  if (!msg) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------------------------------------------------------------- doing things
function act(control, action) {
  cam.press(control, action);
  const msg = dispatch(sim, control, action, () => { draw(); checkStep(); });
  draw();
  toast(msg);
  flashPad(control, action);
  checkStep();
}

function flashPad(control, action) {
  const b = document.querySelector(`[data-a="${control}:${action}"]`);
  if (!b) return;
  b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 300);
}

$('pad').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const [c, a] = b.dataset.a.split(':');
  if (!lesson) highlight(c);
  act(c, a);
});

let selected = null;
function select(id, { move = false } = {}) {
  const c = CONTROLS[id]; if (!c) return;
  selected = id;
  if (!lesson) highlight(id);
  $('partName').textContent = c.name;
  $('partWhere').textContent = c.where;
  $('partWhat').textContent = c.what;
  const box = $('partActions'); box.innerHTML = '';
  for (const [a, label] of c.actions) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => act(id, a);
    box.append(b);
  }
  if (move) goView(c.view);
}

// ---------------------------------------------------------------- lessons
let lesson = null, stepIdx = 0, advancing = false;

function startLesson(id) {
  lesson = LESSONS.find((l) => l.id === id);
  if (!lesson) return;
  stepIdx = 0;
  $('lessonCard').hidden = false;
  $('lessonTitle').textContent = lesson.title;
  if (lesson.view) { sim.panel = lesson.view === 'finder' ? sim.panel : 'screen'; }
  showStep();
}
function endLesson() { lesson = null; $('lessonCard').hidden = true; highlight(selected); }

function showStep() {
  const st = lesson.steps[stepIdx];
  advancing = false;
  $('stepNo').textContent = `Step ${stepIdx + 1} of ${lesson.steps.length}`;
  $('stepNo').classList.remove('done');
  $('stepText').textContent = st.text;
  $('showMe').hidden = !st.show;
  $('prevStep').disabled = stepIdx === 0;
  $('nextStep').textContent = st.done ? 'Skip' : stepIdx === lesson.steps.length - 1 ? 'Finish' : 'Next';
  highlight(st.target);
  select(st.target, { move: true });
  draw();
  if (st.done && st.done(sim)) setTimeout(checkStep, 400);
}

function checkStep() {
  if (!lesson || advancing) return;
  const st = lesson.steps[stepIdx];
  if (!st.done || !st.done(sim)) return;
  advancing = true;
  $('stepNo').classList.add('done');
  setTimeout(() => {
    if (!lesson) return;
    if (stepIdx < lesson.steps.length - 1) { stepIdx++; showStep(); }
    else { toast('Lesson complete'); endLesson(); }
  }, 900);
}

$('nextStep').onclick = () => {
  if (!lesson) return;
  if (stepIdx < lesson.steps.length - 1) { stepIdx++; showStep(); } else endLesson();
};
$('prevStep').onclick = () => { if (lesson && stepIdx > 0) { stepIdx--; showStep(); } };
$('endLesson').onclick = endLesson;
$('showMe').onclick = () => {
  const st = lesson?.steps[stepIdx];
  const next = st?.show?.(sim);
  if (!next) return;
  const [c, a] = next;
  highlight(c);
  if (c !== selected) select(c, { move: CONTROLS[c].view !== CONTROLS[selected]?.view });
  act(c, a);
  // Point back at the step's own control once the demo action is done
  setTimeout(() => { if (lesson && lesson.steps[stepIdx] === st) highlight(st.target); }, 1200);
};

// Lessons list
const list = $('lessonList');
for (const l of LESSONS) {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.textContent = l.title;
  b.onclick = () => { $('lessons').close(); if (location.hash === `#${l.id}`) startLesson(l.id); else location.hash = l.id; };
  li.append(b); list.append(li);
}
$('lessonsBtn').onclick = () => $('lessons').showModal();
$('resetSim').onclick = () => { sim = createSim(); draw(); $('lessons').close(); toast('Camera reset'); };

// Links: #lesson=<id> starts a lesson, #part=<id> points at a control.
function route() {
  // Also accepts a bare name: #erf or #focusmode
  const raw = location.hash.slice(1);
  const h = new URLSearchParams(raw);
  const lessonId = h.get('lesson') || (LESSONS.some((l) => l.id === raw) ? raw : null);
  const partId = h.get('part') || (CONTROLS[raw] ? raw : null);
  if (lessonId) startLesson(lessonId);
  else if (partId) { endLesson(); select(partId, { move: true }); }
}
addEventListener('hashchange', route);

// ---------------------------------------------------------------- loop
function frame(now) {
  if (tween) {
    const k = Math.min(1, (now - tween.t0) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    camera.position.lerpVectors(tween.from, tween.to, e);
    controls.target.lerpVectors(tween.tf, tween.tt, e);
    if (k >= 1) tween = null;
  }
  controls.update();
  cam.animate(now);
  updatePin(now);
  renderer.render(scene3, camera);
  requestAnimationFrame(frame);
}

resize();
draw();
goView('back');
route();
requestAnimationFrame(frame);
