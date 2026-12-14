// Borders drawn around the finished image with Canvas 2D.
// The same code draws the preview and the full-size export, scaled to the image.

export const FRAMES = [
  { id: 'none', label: 'None' },
  { id: 'scan', label: 'Scan edge' },
  { id: 'print', label: 'Print border' },
  { id: 'strip', label: '35mm strip' },
  { id: 'gate', label: 'Projector gate' },
];

// Margins around an image of w x h for a frame type.
export function frameMargins(type, w, h) {
  const short = Math.min(w, h);
  switch (type) {
    case 'scan': { const m = Math.round(short * 0.03); return { l: m, t: m, r: m, b: m }; }
    case 'print': { const m = Math.round(short * 0.06); return { l: m, t: m, r: m, b: m }; }
    case 'strip': {
      const landscape = w >= h;
      const across = Math.round(short * 0.229); // 5.5 mm of rebate on 24 mm frame height
      const along = Math.round(short * 0.05);
      return landscape ? { l: along, t: across, r: along, b: across } : { l: across, t: along, r: across, b: along };
    }
    default: return { l: 0, t: 0, r: 0, b: 0 };
  }
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

// ctx: target 2D context, already holding the image at (m.l, m.t).
// opts: { family, iso, seed, frameNo }
export function drawFrame(ctx, type, imgW, imgH, opts = {}) {
  const m = frameMargins(type, imgW, imgH);
  const W = imgW + m.l + m.r, H = imgH + m.t + m.b;
  const short = Math.min(imgW, imgH);
  // Seeded per photo (file name) and per shuffle.
  const seed = (Math.imul(opts.seed || 7, 2246822519) ^ Math.imul(opts.variation || 0, 3266489917)) >>> 0;
  const rand = rng(seed);
  ctx.save();
  if (type === 'print') {
    ctx.fillStyle = '#f2eee6';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(m.l, m.t, imgW, imgH);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = Math.max(1, short * 0.0012);
    ctx.strokeRect(m.l, m.t, imgW, imgH);
  } else if (type === 'scan') {
    drawScan(ctx, m, imgW, imgH, W, H, short, rand);
  } else if (type === 'strip') {
    drawStrip(ctx, m, imgW, imgH, W, H, opts);
  } else if (type === 'gate') {
    drawGate(ctx, m.l, m.t, imgW, imgH);
  }
  ctx.restore();
  drawDust(ctx, m.l, m.t, imgW, imgH, opts.dust, seed, opts.family === 'Slide');
  if (opts.dateStamp) drawDateStamp(ctx, m.l, m.t, imgW, imgH, opts.date, seed, opts.stampStyle, opts.stampFormat, opts.stampColour);
  return { W, H, m };
}

// Everything below is procedural and seeded per photo (file name + the user's
// "shuffle" count), so no two photos share the same edge, dust or stamp.

function gauss(rand) {
  const u = Math.max(1e-6, rand()), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Smooth random wobble along t in 0..1: a few sines with random frequencies and
// phases, plus a little jitter.
function wobbler(rand, roughness) {
  const parts = [];
  const n = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    parts.push({ f: (0.6 + rand() * 1.6) * Math.pow(2.3, i), ph: rand() * Math.PI * 2, a: Math.pow(0.5, i) * (0.6 + rand() * 0.8) });
  }
  return (t) => parts.reduce((acc, p) => acc + p.a * Math.sin(t * p.f * Math.PI * 2 + p.ph), 0) * 0.4
    + (rand() - 0.5) * 0.08 * roughness;
}

// Filed negative carrier, as on a real full-frame scan:
// image -> soft frame edge -> a band of unexposed film base -> black carrier.
// Per photo: the film sits at a slight angle in the carrier, each side is filed
// differently, corner radii differ, and some carriers have a filing notch.
function drawScan(ctx, m, imgW, imgH, W, H, short, rand) {
  const x0 = m.l, y0 = m.t, x1 = m.l + imgW, y1 = m.t + imgH;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  // 1. The frame edge on film is not razor sharp; how soft depends on the scan's focus.
  const fall = short * (0.004 + rand() * 0.008);
  const edgeDark = 0.55 + rand() * 0.35;
  const edges = [
    [x0, y0, x0 + fall, y0, x0, y0, fall, imgH],
    [x1, y0, x1 - fall, y0, x1 - fall, y0, fall, imgH],
    [x0, y0, x0, y0 + fall, x0, y0, imgW, fall],
    [x0, y1, x0, y1 - fall, x0, y1 - fall, imgW, fall],
  ];
  for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of edges) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, `rgba(14,10,8,${Math.min(1, edgeDark * (0.8 + rand() * 0.4)).toFixed(3)})`);
    g.addColorStop(1, 'rgba(14,10,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  }

  // 2. Carrier opening.
  const tilt = (rand() - 0.5) * 0.012;                  // film slightly crooked: up to ±0.35°
  const amp = short * (0.0025 + rand() * 0.004);        // how rough the filing is
  const out = short * (0.002 + rand() * 0.006);         // how much film base shows
  const sides = [0, 1, 2, 3].map(() => ({ w: wobbler(rand, 0.5 + rand()), shift: (rand() - 0.35) * 1.6 }));
  const radii = [0, 1, 2, 3].map(() => short * (0.003 + Math.pow(rand(), 1.5) * 0.02));
  const notch = rand() < 0.35
    ? { side: Math.floor(rand() * 4), at: 0.15 + rand() * 0.7, w: short * (0.02 + rand() * 0.03), d: short * (0.004 + rand() * 0.006) }
    : null;

  const pts = [];
  const N = 180;
  const side = (k, ax, ay, bx, by, nx, ny) => {
    const len = Math.hypot(bx - ax, by - ay);
    for (let i = 0; i < N; i++) {
      const t = i / N;
      let o = out + (sides[k].shift + sides[k].w(t)) * amp;
      if (notch && notch.side === k) {
        const along = len * Math.abs(t - notch.at);
        if (along < notch.w / 2) o += notch.d * Math.min(1, (notch.w / 2 - along) / (short * 0.002));
      }
      pts.push([ax + (bx - ax) * t - nx * o, ay + (by - ay) * t - ny * o]);
    }
  };
  const corner = (ccx, ccy, r, a0, a1, k0, k1) => {
    const o = out + ((sides[k0].shift + sides[k0].w(1)) + (sides[k1].shift + sides[k1].w(0))) / 2 * amp;
    for (let i = 1; i < 10; i++) {
      const a = a0 + (a1 - a0) * (i / 10);
      pts.push([ccx + Math.cos(a) * (r + o), ccy + Math.sin(a) * (r + o)]);
    }
  };
  const [r0, r1, r2, r3] = radii;
  side(0, x0 + r0, y0, x1 - r1, y0, 0, 1);
  corner(x1 - r1, y0 + r1, r1, -Math.PI / 2, 0, 0, 1);
  side(1, x1, y0 + r1, x1, y1 - r2, -1, 0);
  corner(x1 - r2, y1 - r2, r2, 0, Math.PI / 2, 1, 2);
  side(2, x1 - r2, y1, x0 + r3, y1, 0, -1);
  corner(x0 + r3, y1 - r3, r3, Math.PI / 2, Math.PI, 2, 3);
  side(3, x0, y1 - r3, x0, y0 + r0, 1, 0);
  corner(x0 + r0, y0 + r0, r0, Math.PI, Math.PI * 1.5, 3, 0);
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const opening = new Path2D();
  pts.forEach(([px, py], i) => {
    const dx = px - cx, dy = py - cy;
    const X = cx + ct * dx - st * dy, Y = cy + st * dx + ct * dy;
    if (i) opening.lineTo(X, Y); else opening.moveTo(X, Y);
  });
  opening.closePath();

  // Film base between frame and carrier; its density drifts along the film.
  ctx.save();
  ctx.clip(opening);
  const base = ctx.createLinearGradient(0, 0, W, H);
  const b0 = 20 + Math.floor(rand() * 10), b1 = 14 + Math.floor(rand() * 10);
  base.addColorStop(0, `rgb(${b0 + 6},${b0 - 2},${b0 - 8})`);
  base.addColorStop(1, `rgb(${b1 + 6},${b1 - 2},${b1 - 8})`);
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.rect(x0, y0, imgW, imgH);
  ctx.fill('evenodd');
  ctx.restore();

  // Carrier, more or less in focus.
  const carrier = new Path2D();
  carrier.rect(0, 0, W, H);
  carrier.addPath(opening);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = Math.max(1, short * (0.0006 + rand() * 0.002));
  ctx.fillStyle = '#050505';
  ctx.fill(carrier, 'evenodd');
  ctx.restore();

  // Light piping: sometimes the edge picks up a faint glow from the scanner light.
  if (rand() < 0.45) {
    ctx.save();
    ctx.clip(opening);
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = `rgba(255,${200 + Math.floor(rand() * 40)},170,${(0.04 + rand() * 0.08).toFixed(3)})`;
    ctx.lineWidth = short * (0.002 + rand() * 0.004);
    ctx.filter = `blur(${(short * 0.002).toFixed(1)}px)`;
    ctx.stroke(opening);
    ctx.restore();
  }
}

// Dust and fibres. Real dust clusters, comes in a long tail of sizes and is
// partly out of focus. On negative scans it prints light; on slides, dark.
function drawDust(ctx, x0, y0, imgW, imgH, amount, seed, dark) {
  if (!(amount > 0)) return;
  const rand = rng(((seed || 7) * 2654435761) >>> 0);
  const short = Math.min(imgW, imgH);
  const areaK = Math.sqrt((imgW * imgH) / (short * short * 1.5));
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, imgW, imgH);
  ctx.clip();
  const ink = dark ? [12, 10, 9] : [246, 242, 234];

  // Where dust gathers: a few clusters, plus a scatter everywhere.
  const clusters = [];
  const nc = 1 + Math.floor(rand() * 4);
  for (let i = 0; i < nc; i++) clusters.push({ x: rand(), y: rand(), s: 0.05 + rand() * 0.18 });
  const place = () => {
    if (rand() < 0.55) {
      const c = clusters[Math.floor(rand() * clusters.length)];
      return [c.x + gauss(rand) * c.s, c.y + gauss(rand) * c.s * 0.8];
    }
    return [rand(), rand()];
  };
  const px1 = Math.max(0.5, short / 3000);             // about one pixel at full size
  const fill = (alpha) => `rgba(${ink[0]},${ink[1]},${ink[2]},${alpha.toFixed(3)})`;

  // 1. Pin-points: the bulk. Tiny, sharp, one or two pixels.
  const points = Math.round((amount * amount * 90 + amount * 10) * areaK);
  for (let i = 0; i < points; i++) {
    const [fx, fy] = place();
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) continue;
    const r = px1 * (0.5 + Math.pow(rand(), 3) * 1.5);
    ctx.fillStyle = fill(0.35 + rand() * 0.6);
    ctx.fillRect(x0 + fx * imgW - r, y0 + fy * imgH - r, r * 2, r * 2 * (0.6 + rand() * 0.8));
  }

  // 2. Flecks: fewer, irregular and often elongated, some out of focus.
  const flecks = Math.round((amount * amount * 14 + amount * 3) * areaK);
  for (let i = 0; i < flecks; i++) {
    const [fx, fy] = place();
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) continue;
    const cx = x0 + fx * imgW, cy = y0 + fy * imgH;
    const r = short * Math.min(0.005, 0.0006 / Math.pow(Math.max(0.03, rand()), 0.6));
    const stretch = 0.25 + rand() * 0.75;                // 0.25 = sliver, 1 = roundish
    const rot = rand() * Math.PI * 2;
    const n = 7 + Math.floor(rand() * 7);
    const shape = new Path2D();
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * (0.45 + rand() * 0.75);            // jagged outline
      const ex = Math.cos(a) * rr, ey = Math.sin(a) * rr * stretch;
      const X = cx + ex * Math.cos(rot) - ey * Math.sin(rot), Y = cy + ex * Math.sin(rot) + ey * Math.cos(rot);
      if (k) shape.lineTo(X, Y); else shape.moveTo(X, Y);
    }
    const sharp = rand();
    ctx.filter = sharp < 0.45 ? `blur(${(r * (0.9 - sharp * 1.6)).toFixed(2)}px)` : 'none';
    ctx.fillStyle = fill((0.4 + rand() * 0.5) * (0.6 + sharp * 0.4));
    ctx.fill(shape);
  }
  ctx.filter = 'none';

  // Fibres: tapered, curving, sometimes soft. Not on every photo.
  const fibres = Math.floor(amount * (0.5 + rand() * 2.5) * areaK + (rand() < amount ? 1 : 0));
  for (let h = 0; h < fibres; h++) {
    const len = short * (0.008 + Math.pow(rand(), 2.5) * 0.12);   // mostly short bits, the odd long hair
    let px = x0 + rand() * imgW, py = y0 + rand() * imgH;
    let a = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * 0.5;
    const steps = 24;
    const width = Math.max(0.5, short * (0.00025 + rand() * 0.0005));
    const alpha = 0.25 + rand() * 0.45;
    ctx.filter = rand() < 0.4 ? `blur(${(width * 0.8).toFixed(2)}px)` : 'none';
    ctx.lineCap = 'round';
    for (let i = 0; i < steps; i++) {
      a += bend * 0.3 + (rand() - 0.5) * 0.25;
      const nx = px + Math.cos(a) * len / steps, ny = py + Math.sin(a) * len / steps;
      const t = i / steps;
      ctx.lineWidth = width * (0.35 + Math.sin(Math.PI * t) * 0.9);   // tapered ends
      ctx.strokeStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${(alpha * (0.6 + Math.sin(Math.PI * t) * 0.4)).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      px = nx; py = ny;
    }
  }
  ctx.restore();
}

// The orange date imprint of 90s compact cameras: 'YY MM DD, bottom right,
// with the soft glow the LEDs left on the film.
export const STAMP_STYLES = [['led', 'LED'], ['lcd', 'Slim LCD'], ['dot', 'Dot matrix'], ['type', 'Typewriter']];
export const STAMP_FORMATS = [['ymd', "'YY MM DD"], ['mdy', "MM DD 'YY"], ['dmy', "DD MM 'YY"], ['time', 'DD HH:MM']];
export const STAMP_COLOURS = {
  orange: { bloom: 'rgb(255,70,10)', core: 'rgb(255,170,70)' },
  red: { bloom: 'rgb(255,30,10)', core: 'rgb(255,90,60)' },
  yellow: { bloom: 'rgb(255,150,20)', core: 'rgb(255,215,110)' },
};

export function dateText(date, format = 'ymd') {
  const d = date instanceof Date && !isNaN(date) ? date : new Date();
  const p = (n) => String(n).padStart(2, '0');
  const y = `'${p(d.getFullYear() % 100)}`, m = p(d.getMonth() + 1), day = p(d.getDate());
  if (format === 'mdy') return `${m} ${day} ${y}`;
  if (format === 'dmy') return `${day} ${m} ${y}`;
  // Date backs showed three fields at a time: the day-and-time mode drops year and month.
  if (format === 'time') return `${day}  ${p(d.getHours())}:${p(d.getMinutes())}`;
  return `${y} ${m} ${day}`;
}

// 5x7 dot-matrix digits (rows top to bottom, 5 bits each).
const DOTS = {
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14], '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12], ':': [0, 12, 12, 0, 12, 12, 0],
};

// Seven-segment digits, as a camera date back's LEDs draw them.
const SEGMENTS = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd',
  '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
};
function segPath(ch, x, y, w, h, t, skew = 0.12) {
  const sk = w * skew; // slightly italic, like most date backs
  const P = (px, py) => [x + px * w + (1 - py) * sk, y + py * h];
  const segs = {
    a: [[0.12, 0], [0.88, 0]], b: [[1, 0.06], [1, 0.47]], c: [[1, 0.53], [1, 0.94]],
    d: [[0.12, 1], [0.88, 1]], e: [[0, 0.53], [0, 0.94]], f: [[0, 0.06], [0, 0.47]], g: [[0.12, 0.5], [0.88, 0.5]],
  };
  const path = new Path2D();
  for (const s of SEGMENTS[ch] || '') {
    const [[ax, ay], [bx, by]] = segs[s];
    const [X1, Y1] = P(ax, ay), [X2, Y2] = P(bx, by);
    const horiz = Math.abs(Y2 - Y1) < Math.abs(X2 - X1);
    const dx = horiz ? 0 : t / 2, dy = horiz ? t / 2 : 0;
    path.moveTo(X1 - dx, Y1 - dy); path.lineTo(X2 - dx, Y2 - dy);
    path.lineTo(X2 + dx, Y2 + dy); path.lineTo(X1 + dx, Y1 + dy); path.closePath();
  }
  return path;
}

// The date is exposed onto the film by orange LEDs: soft-edged, each digit a
// little different in density, with a red-orange bloom that shows on dark areas
// and nearly vanishes on bright ones. Size, position and angle vary per photo.
function drawDateStamp(ctx, x0, y0, imgW, imgH, date, seed, style = 'led', format = 'ymd', colour = 'orange') {
  const rand = rng(((seed || 7) * 40503 + 17) >>> 0);
  const short = Math.min(imgW, imgH);
  const h = short * (0.036 + rand() * 0.008);
  const w = h * (style === 'dot' ? 0.62 : style === 'type' ? 0.6 : 0.52), gap = h * 0.2;
  const t = h * (style === 'lcd' ? 0.075 : 0.13);
  const text = dateText(date, format);
  const glyphs = [];
  let x = 0;
  for (const ch of text) {
    if (ch === "'") { glyphs.push({ ch, x }); x += w * 0.45; continue; }
    if (ch === ' ') { x += w * 0.7; continue; }
    if (ch === ':') { glyphs.push({ ch, x }); x += w * 0.5; continue; }
    glyphs.push({ ch, x }); x += w + gap;
  }
  const totalW = x;
  const pad = Math.ceil(h * 1.2);
  const off = document.createElement('canvas');
  off.width = Math.ceil(totalW + pad * 2); off.height = Math.ceil(h + pad * 2);
  const o = off.getContext('2d');
  o.translate(pad, pad);
  for (const g of glyphs) {
    o.fillStyle = `rgba(255,255,255,${(0.72 + rand() * 0.28).toFixed(3)})`;
    const jy = (rand() - 0.5) * h * 0.03;
    if (style === 'type') {
      // Typewriter-style imprint (some 70s and 80s backs used a printed mask).
      o.font = `700 ${h * 1.15}px "Courier New", Courier, "Nimbus Mono PS", monospace`;
      o.textBaseline = 'top';
      o.fillText(g.ch, g.x, jy - h * 0.08);
    } else if (style === 'dot' && DOTS[g.ch]) {
      const rows = DOTS[g.ch], cw = w / 5, rh = h / 7, r = Math.min(cw, rh) * 0.38;
      for (let ry = 0; ry < 7; ry++) {
        for (let cx = 0; cx < 5; cx++) {
          if (rows[ry] & (16 >> cx)) { o.beginPath(); o.arc(g.x + (cx + 0.5) * cw, jy + (ry + 0.5) * rh, r, 0, Math.PI * 2); o.fill(); }
        }
      }
    } else if (g.ch === "'") {
      o.beginPath(); o.ellipse(g.x + w * 0.2, jy + h * 0.1, Math.max(t, h * 0.08) * 0.45, Math.max(t, h * 0.08) * 0.9, 0.3, 0, Math.PI * 2); o.fill();
    } else if (g.ch === ':') {
      for (const yy of [0.3, 0.7]) { o.beginPath(); o.arc(g.x + w * 0.2, jy + h * yy, h * 0.06, 0, Math.PI * 2); o.fill(); }
    } else {
      o.fill(segPath(g.ch, g.x, jy, w, h, t, style === 'lcd' ? 0 : 0.12));
    }
  }
  const tinted = (colour) => {
    const c = document.createElement('canvas');
    c.width = off.width; c.height = off.height;
    const cx = c.getContext('2d');
    cx.drawImage(off, 0, 0);
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = colour;
    cx.fillRect(0, 0, c.width, c.height);
    return c;
  };
  const col = STAMP_COLOURS[colour] || STAMP_COLOURS.orange;
  const bloom = tinted(col.bloom);
  const core = tinted(col.core);
  const px = x0 + imgW - short * (0.05 + rand() * 0.03) - totalW - pad;
  const py = y0 + imgH - short * (0.045 + rand() * 0.03) - h - pad;

  // Draw the stamp's light (bloom + core) on black, in a layer covering its area.
  const bx = Math.max(0, Math.floor(px)), by = Math.max(0, Math.floor(py));
  const bw = Math.min(ctx.canvas.width - bx, Math.ceil(off.width + 2)), bh = Math.min(ctx.canvas.height - by, Math.ceil(off.height + 2));
  if (bw <= 0 || bh <= 0) return;
  const layer = document.createElement('canvas');
  layer.width = bw; layer.height = bh;
  const l = layer.getContext('2d');
  l.fillStyle = '#000';
  l.fillRect(0, 0, bw, bh);
  l.translate(px - bx + off.width / 2, py - by + off.height / 2);
  l.rotate((rand() - 0.5) * 0.012);
  l.translate(-off.width / 2, -off.height / 2);
  l.globalCompositeOperation = 'lighter';
  l.globalAlpha = 0.65 + rand() * 0.2;
  l.filter = `blur(${(h * (0.22 + rand() * 0.12)).toFixed(1)}px)`;
  l.drawImage(bloom, 0, 0);
  l.globalAlpha = 0.8 + rand() * 0.15;
  l.filter = `blur(${(h * (0.04 + rand() * 0.035)).toFixed(2)}px)`;
  l.drawImage(core, 0, 0);

  // The LEDs expose the film: on a dark area that light is most of what the
  // negative records, so the stamp glows strongly; on a bright area it barely
  // adds anything. Blend pixel by pixel according to what is underneath.
  const bg = ctx.getImageData(bx, by, bw, bh);
  const st = l.getImageData(0, 0, bw, bh).data;
  const d = bg.data;
  for (let i = 0; i < d.length; i += 4) {
    const s0 = st[i], s1 = st[i + 1], s2 = st[i + 2];
    if (s0 + s1 + s2 === 0) continue;
    const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    const vis = Math.pow(1 - L, 1.6) * 1.15 + 0.04;
    d[i] = Math.min(255, d[i] + s0 * vis);
    d[i + 1] = Math.min(255, d[i + 1] + s1 * vis);
    d[i + 2] = Math.min(255, d[i + 2] + s2 * vis);
  }
  ctx.putImageData(bg, bx, by);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStrip(ctx, m, imgW, imgH, W, H, opts) {
  const landscape = imgW >= imgH;
  const fam = opts.family || 'Colour negative';
  const slide = fam === 'Slide';
  const bw = fam === 'Black & white' || opts.bw;
  const rebate = slide ? '#050505' : bw ? '#161616' : '#120e0c';
  const hole = slide ? '#efece4' : '#020202';
  const ink = slide ? '#f0c46a' : bw ? '#d8d8d4' : '#e8a24c';

  // Work in "strip space": film runs along x. Rotate for portrait images.
  ctx.save();
  if (!landscape) {
    ctx.translate(W, 0);
    ctx.rotate(Math.PI / 2);
  }
  const L = landscape ? W : H;       // length along the film
  const A = landscape ? H : W;       // across the film
  const fh = landscape ? imgH : imgW; // frame height (24 mm)
  const mm = fh / 24;
  const imgStart = landscape ? m.l : m.t;
  const imgLen = landscape ? imgW : imgH;
  const top = (A - fh) / 2;

  ctx.fillStyle = rebate;
  ctx.beginPath();
  ctx.rect(0, 0, L, A);
  ctx.rect(imgStart, top, imgLen, fh);
  ctx.fill('evenodd');

  // Perforations: 1.98 x 2.79 mm, 4.75 mm pitch, centred 3.4 mm in from each film edge.
  const pw = 1.98 * mm, ph = 2.79 * mm, pitch = 4.75 * mm, rr = 0.5 * mm;
  const edgeOff = (A - 35 * mm) / 2; // in case the strip is cropped
  const y1 = edgeOff + 3.4 * mm - ph / 2;
  const y2 = A - edgeOff - 3.4 * mm - ph / 2;
  const first = ((L / 2) % pitch) - pitch / 2;
  ctx.fillStyle = hole;
  ctx.beginPath();
  for (let x = first; x < L; x += pitch) {
    if (x + pw < 0) continue;
    roundRect(ctx, x, y1, pw, ph, rr);
    roundRect(ctx, x, y2, pw, ph, rr);
  }
  ctx.fill();

  // Edge markings: frame numbers along the bottom edge, film speed along the top.
  const fontPx = Math.max(6, 0.8 * mm);
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.85;
  ctx.font = `600 ${fontPx}px ui-monospace, "DejaVu Sans Mono", monospace`;
  ctx.textBaseline = 'middle';
  const n = opts.frameNo || 14;
  const yb = A - edgeOff - 0.9 * mm;
  const yt = edgeOff + 0.9 * mm;
  ctx.fillText(`${n}`, imgStart + imgLen * 0.12, yb);
  ctx.fillText(`▸ ${n}A`, imgStart + imgLen * 0.62, yb);
  ctx.fillText(`${n - 1}A`, Math.max(2 * mm, imgStart - 6 * mm), yb);
  if (opts.iso) ctx.fillText(`${opts.iso}  ·  ${n}`, imgStart + imgLen * 0.35, yt);
  ctx.globalAlpha = 1;
  ctx.restore();
}

// Draws image + frame onto a 2D context sized to fit. Returns the composite size.
export function composeInto(canvas, image, type, opts) {
  const m = frameMargins(type, image.width, image.height);
  const W = image.width + m.l + m.r, H = image.height + m.t + m.b;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(image, m.l, m.t);
  drawFrame(ctx, type, image.width, image.height, opts);
  return { W, H, m };
}

// ---------------------------------------------------------------- motion-picture dirt
// Per-frame marks for video, as on a projected release print:
//  - negative dirt prints white, positive (print) dirt prints black; both change every frame
//  - a scratch runs down the frame for a stretch of frames, wandering slightly
//  - now and then a soft chemical/bleach stain flashes for two or three frames
// Deterministic per frame number, so preview and export match. Cheap enough for every frame.
// Dirt and damage on a projected print, new every frame and deterministic
// (the same frame always gets the same marks, so preview and export agree).
//  - Most frames are clean. Marks come in dirtier stretches, as reels do.
//  - White specks: dust on the negative, printed into every copy (clear spots).
//    Black specks: dust on the print itself. Both slightly soft, as the
//    projector lens sees them.
//  - A hair caught in the gate stays put for seconds, quivering at an edge.
//  - Scratches run down the reel for a second or more and wander sideways.
//    Base-side scratches scatter light and print dark; emulsion scratches cut
//    through the dye layers and show bright or cyan-green.
//  - Rarely, a soft chemical stain for two or three frames.
export function drawFilmDirt(ctx, w, h, frameNo, seed, amount, { dx = 0, dy = 0, sinceCut = Infinity } = {}) {
  if (!(amount > 0)) return;
  const frame = rng(((seed * 2654435761) ^ Math.imul(frameNo + 1, 2246822519)) >>> 0);
  const short = Math.min(w, h);
  const soft = Math.max(0.35, short * 0.0006);
  ctx.save();
  // Marks on the film move with it as it weaves; a hair in the gate does not.
  ctx.translate(dx, dy);
  ctx.filter = `blur(${soft.toFixed(2)}px)`;

  // How dirty this stretch of the reel is (changes every two seconds or so).
  const stretch = rng(((seed * 7919) ^ Math.imul(Math.floor(frameNo / 48) + 5, 2654435761)) >>> 0);
  const dirtiness = amount * (0.35 + 1.3 * Math.pow(stretch(), 2));
  // Poisson count of specks: usually none, now and then one to three.
  const lambda = dirtiness * 1.6;
  let specks = 0;
  for (let L = Math.exp(-lambda), q = frame(); q > L && specks < 12; q *= frame()) specks++;

  for (let i = 0; i < specks; i++) {
    const white = frame() < 0.62;
    const x = frame() * w, y = frame() * h;
    const r = short * (0.0007 + Math.pow(frame(), 3.5) * 0.0055);
    const alpha = 0.55 + frame() * 0.4;
    ctx.fillStyle = white ? `rgba(250,246,236,${alpha.toFixed(2)})` : `rgba(6,5,4,${alpha.toFixed(2)})`;
    ctx.beginPath();
    const n = 9, rot = frame() * 6.28, st = 0.35 + frame() * 0.65;
    for (let k = 0; k <= n; k++) {
      const ang = (k / n) * Math.PI * 2, rr = r * (0.45 + frame() * 0.8);
      const ex = Math.cos(ang) * rr, ey = Math.sin(ang) * rr * st;
      const X = x + ex * Math.cos(rot) - ey * Math.sin(rot), Y = y + ex * Math.sin(rot) + ey * Math.cos(rot);
      if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.fill();
    // A loose fibre now and then: a thin curling line, a single frame long.
    if (frame() < 0.1) {
      ctx.strokeStyle = white ? 'rgba(245,240,230,0.6)' : 'rgba(8,6,5,0.65)';
      ctx.lineWidth = Math.max(0.6, short * 0.0007);
      ctx.beginPath();
      let px = x, py = y, ang = frame() * 6.28;
      ctx.moveTo(px, py);
      for (let k = 0; k < 14; k++) { ang += (frame() - 0.5) * 0.8; px += Math.cos(ang) * short * 0.005; py += Math.sin(ang) * short * 0.005; ctx.lineTo(px, py); }
      ctx.stroke();
    }
  }

  // A hair in the gate: decided per stretch of about six seconds, sharp at the
  // edge of the frame, quivering slightly with every frame.
  const hairBlock = Math.floor(frameNo / 140);
  const hb = rng(((seed * 31337) ^ Math.imul(hairBlock + 13, 3266489917)) >>> 0);
  if (hb() < amount * 0.35) {
    const side = Math.floor(hb() * 4);
    const along = 0.15 + hb() * 0.7;
    const len = short * (0.05 + hb() * 0.09);
    const bx = side === 1 ? w : side === 3 ? 0 : along * w;
    const by = side === 0 ? 0 : side === 2 ? h : along * h;
    let ang = [Math.PI / 2, Math.PI, -Math.PI / 2, 0][side] + (hb() - 0.5) * 0.9;
    const curl = (hb() - 0.5) * 0.5;
    const quiver = (frame() - 0.5) * 0.04;
    ctx.save();
    ctx.translate(-dx, -dy);
    ctx.filter = `blur(${(soft * 0.6).toFixed(2)}px)`;
    ctx.strokeStyle = 'rgba(5,4,3,0.85)';
    ctx.lineWidth = Math.max(0.8, short * 0.0011);
    ctx.lineCap = 'round';
    ctx.beginPath();
    let px = bx, py = by;
    ctx.moveTo(px, py);
    for (let k = 0; k < 18; k++) {
      ang += curl * 0.18 + quiver + Math.sin(k * 0.9 + hairBlock) * 0.05;
      px += Math.cos(ang) * len / 18; py += Math.sin(ang) * len / 18;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Scratches: decided per second of film, wandering a little frame to frame.
  ctx.filter = `blur(${(soft * 0.8).toFixed(2)}px)`;
  const block = Math.floor(frameNo / 24);
  for (let s2 = 0; s2 < 2; s2++) {
    const sb = rng(((seed * 40503 + s2 * 977) ^ Math.imul(block + 7, 3266489917)) >>> 0);
    if (sb() >= amount * (s2 ? 0.12 : 0.4)) continue;
    // The same scratch tends to carry on into the next second: anchor its
    // position to the longer stretch so it doesn't jump.
    const lane = rng(((seed * 104729 + s2) ^ Math.imul(Math.floor(block / 3) + 1, 2654435761)) >>> 0);
    const x0 = (0.08 + lane() * 0.84) * w + (sb() - 0.5) * short * 0.01;
    const kind = sb();
    const drift = Math.sin(frameNo * 0.31 + sb() * 6) * short * 0.0025;
    const width = Math.max(0.7, short * (0.0005 + sb() * 0.0011));
    const a = 0.22 + sb() * 0.3;
    // Base-side: dark grey. Emulsion: bright, or cyan-green where only the top dye layers went.
    ctx.strokeStyle = kind < 0.45 ? `rgba(14,12,10,${a.toFixed(2)})`
      : kind < 0.75 ? `rgba(240,238,228,${a.toFixed(2)})` : `rgba(120,230,200,${(a * 0.9).toFixed(2)})`;
    ctx.lineWidth = width;
    // Some scratches flicker in and out along their length.
    const broken = sb() < 0.35;
    ctx.beginPath();
    let pen = false;
    for (let y = 0; y <= h; y += h / 24) {
      const x = x0 + drift + Math.sin(y / h * 3 + block) * short * 0.002;
      if (broken && frame() < 0.25) { pen = false; continue; }
      if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
    }
    ctx.stroke();
  }

  // At a cut, where the negative was spliced: the cement splice shows as a
  // bright bar at the frame line for one frame, and the frames either side
  // often carry stains from handling.
  ctx.filter = `blur(${(soft * 1.5).toFixed(2)}px)`;
  if (sinceCut <= 1) {
    const cs = rng(((seed * 1013) ^ Math.imul(frameNo - sinceCut + 17, 2654435761)) >>> 0);
    if (sinceCut === 0 && cs() < 0.5 + amount * 0.4) {
      const top = cs() < 0.5;
      const bh = h * (0.01 + cs() * 0.012);
      ctx.fillStyle = `rgba(250,246,232,${(0.35 + cs() * 0.3).toFixed(2)})`;
      ctx.fillRect(-dx, top ? -dy : h - bh - dy, w, bh);
    }
  }

  // Chemical stain: rare, soft, warm or cyan, for a couple of frames; much
  // likelier on the frames next to a cut.
  ctx.filter = 'none';
  const stainBlock = Math.floor(frameNo / 3);
  const ss = rng(((seed * 9301) ^ Math.imul(stainBlock + 3, 2654435761)) >>> 0);
  if (ss() < amount * (sinceCut <= 2 ? 0.45 : 0.02)) {
    const cx = ss() * w, cy = ss() * h, rad = short * (0.05 + ss() * 0.15);
    const warm = ss() < 0.6;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, warm ? 'rgba(255,190,120,0.2)' : 'rgba(120,220,230,0.16)');
    g.addColorStop(0.6, warm ? 'rgba(255,170,90,0.09)' : 'rgba(110,200,220,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  ctx.restore();
}

// Gate weave and flicker for time t (seconds) and frame number.
// Returns { weave: [dx, dy, angle, zoom] in source pixels for a frame `h` tall, ev }.
// Smooth random motion: hashed values at whole steps, joined with a smooth
// curve. Unlike sine waves it never repeats and never looks like a loop.
function hash01(seed, i) {
  let x = Math.imul((seed ^ Math.imul(i, 0x27d4eb2d)) >>> 0, 0x165667b1) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
function smoothNoise(seed, x) {
  const i = Math.floor(x), f = x - i;
  const v = (k) => hash01(seed, i + k) * 2 - 1;
  // Catmull-Rom through four points: smooth, no flat spots at the steps.
  const p0 = v(-1), p1 = v(0), p2 = v(1), p3 = v(2);
  return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

// Gate weave and flicker for frame `frameNo` (time t). Weave copies how real
// film moves, as layers that each have their own speed and size:
//  - the camera's own registration: a slow wander (about 0.3 Hz)
//  - the contact printer: a little faster and smaller (about 0.9 Hz)
//  - the projector: faster still (about 2 Hz)
//  - the sprocket: a repeating pattern every 4 frames (a 16-tooth sprocket
//    turns once per four 4-perf frames), mostly vertical
//  - the claw: a tiny random settle on every frame, larger vertically
//  - now and then a jolt, as at a splice or a sticky frame, that dies away
//    over a few frames; always at a cut between clips (sinceCut = 0, 1, 2 …)
// Sideways and vertical motion differ; the whole thing is about two pixels at
// 1080p at full strength and moves in fractions of a pixel.
export function motionAt(t, frameNo, seed, weaveAmt, flickerAmt, h, sinceCut = Infinity) {
  const j = rng(((seed * 69069) ^ Math.imul(frameNo + 11, 2246822519)) >>> 0);
  const ft = frameNo / 24;                     // film time, so preview and export agree
  const A = weaveAmt * 0.0019 * h;
  const n = (k, hz) => smoothNoise((seed * 31 + k * 7919) >>> 0, ft * hz);
  const sprocket = [0, 0.6, -0.2, -0.5].map((v, i) => v + (hash01(seed, 900 + i) - 0.5) * 0.5)[frameNo & 3];
  let dx = A * (0.38 * n(1, 0.31) + 0.2 * n(2, 0.9) + 0.12 * n(3, 2.1) + 0.06 * sprocket + 0.07 * (j() - 0.5));
  let dy = A * (0.45 * n(4, 0.27) + 0.25 * n(5, 0.85) + 0.16 * n(6, 1.9) + 0.18 * sprocket + 0.12 * (j() - 0.5));
  // Jolts: one every 10–25 seconds, and at every cut.
  const block = Math.floor(frameNo / 360);
  const joltAt = block * 360 + Math.floor(hash01(seed, 500 + block) * 300);
  const since = Math.min(sinceCut, frameNo >= joltAt && hash01(seed, 700 + block) < 0.6 ? frameNo - joltAt : Infinity);
  if (since < 8) {
    const k = Math.exp(-since * 0.7) * (since === 0 ? 1 : Math.cos(since * 1.9));
    dy += A * 1.1 * k * (hash01(seed, 800 + frameNo - since) < 0.5 ? -1 : 1);
    dx += A * 0.25 * k;
  }
  const angle = weaveAmt * 0.00035 * n(7, 0.22);
  const zoom = 1 - weaveAmt * 0.008;          // hide the moving edges
  const ev = flickerAmt * (0.05 * n(8, 1.7) + 0.035 * n(9, 6.5) + 0.05 * (j() - 0.5));
  return { weave: [dx, dy, angle, zoom], ev };
}

// Projector or camera gate: the frame's rounded corners and soft dark edge,
// as on projected Super 8 and 16mm. Drawn inside the picture.
export function drawGate(ctx, x0, y0, w, h) {
  const short = Math.min(w, h);
  const r = short * 0.07, inset = short * 0.012;
  const path = new Path2D();
  path.rect(x0 - 2, y0 - 2, w + 4, h + 4);
  const x = x0 + inset, y = y0 + inset, ww = w - inset * 2, hh = h - inset * 2;
  path.moveTo(x + r, y);
  path.arcTo(x + ww, y, x + ww, y + hh, r);
  path.arcTo(x + ww, y + hh, x, y + hh, r);
  path.arcTo(x, y + hh, x, y, r);
  path.arcTo(x, y, x + ww, y, r);
  path.closePath();
  ctx.save();
  ctx.filter = `blur(${(short * 0.006).toFixed(1)}px)`;
  ctx.fillStyle = '#050403';
  ctx.fill(path, 'evenodd');
  ctx.restore();
}
