// Borders drawn around the finished image with Canvas 2D.
// The same code draws the preview and the full-size export, scaled to the image.

export const FRAMES = [
  { id: 'none', label: 'None' },
  { id: 'scan', label: 'Scan edge' },
  { id: 'print', label: 'Print border' },
  { id: 'strip', label: '35mm strip' },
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
  const rand = rng(opts.seed || 7);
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
  }
  ctx.restore();
  drawDust(ctx, m.l, m.t, imgW, imgH, opts.dust, opts.seed);
  if (opts.dateStamp) drawDateStamp(ctx, m.l, m.t, imgW, imgH, opts.date);
  return { W, H, m };
}

// Filed negative carrier, as on a real full-frame scan:
// image -> soft frame edge -> a band of unexposed film base -> black carrier
// with an irregular filed edge, plus a few specks of dust.
function drawScan(ctx, m, imgW, imgH, W, H, short, rand) {
  const x0 = m.l, y0 = m.t, x1 = m.l + imgW, y1 = m.t + imgH;

  // 1. The frame edge on film is not razor sharp: darken softly into the base.
  const fall = short * 0.008;
  const edges = [
    [x0, y0, x0 + fall, y0, x0, y0, fall, imgH],
    [x1, y0, x1 - fall, y0, x1 - fall, y0, fall, imgH],
    [x0, y0, x0, y0 + fall, x0, y0, imgW, fall],
    [x0, y1, x0, y1 - fall, x0, y1 - fall, imgW, fall],
  ];
  for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of edges) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, 'rgba(14,10,8,0.75)');
    g.addColorStop(1, 'rgba(14,10,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  }

  // 2. Irregular carrier opening, a little larger than the frame on some sides.
  // Each side gets its own low-frequency wobble, so nothing repeats.
  const wobble = () => {
    const parts = [1.2, 3.1, 7.3, 17.9].map((f, i) => ({
      f: f * (0.8 + rand() * 0.4), ph: rand() * Math.PI * 2, a: [1, 0.45, 0.22, 0.1][i],
    }));
    const base = (rand() - 0.3) * 0.7; // how far this side sits from the frame edge
    return (t) => base + parts.reduce((acc, p) => acc + p.a * Math.sin(t * p.f * Math.PI * 2 + p.ph), 0) * 0.35
      + (rand() - 0.5) * 0.06;
  };
  const amp = short * 0.0045, out = short * 0.004;
  const sides = [wobble(), wobble(), wobble(), wobble()];
  const radii = [0, 1, 2, 3].map(() => short * (0.006 + rand() * 0.012));
  const pts = [];
  const N = 160;
  const side = (k, ax, ay, bx, by, nx, ny) => {
    for (let i = 0; i < N; i++) {
      const t = i / N;
      const o = out + sides[k](t) * amp;
      pts.push([ax + (bx - ax) * t - nx * o, ay + (by - ay) * t - ny * o]);
    }
  };
  // Rounded corner joining two sides: centre inset by the radius, swept in 8 steps.
  const corner = (cx, cy, r, a0, a1, k0, k1) => {
    const o = out + ((sides[k0](1) + sides[k1](0)) / 2) * amp;
    for (let i = 1; i < 8; i++) {
      const a = a0 + (a1 - a0) * (i / 8);
      pts.push([cx + Math.cos(a) * (r + o), cy + Math.sin(a) * (r + o)]);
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
  const opening = new Path2D();
  opening.moveTo(pts[0][0], pts[0][1]);
  for (const [px, py] of pts) opening.lineTo(px, py);
  opening.closePath();

  // Film base between frame and carrier (where the opening is wider than the frame).
  ctx.save();
  ctx.clip(opening);
  ctx.fillStyle = '#1b130e';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.rect(x0, y0, imgW, imgH);
  ctx.fill('evenodd');
  ctx.restore();

  // Carrier, with a slightly soft edge (it sits a little out of focus).
  const carrier = new Path2D();
  carrier.rect(0, 0, W, H);
  carrier.addPath(opening);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = Math.max(1, short * 0.0012);
  ctx.fillStyle = '#050505';
  ctx.fill(carrier, 'evenodd');
  ctx.restore();

}

// Dust and the odd fibre, as white marks (dust on a negative prints light).
// amount 0..1. Positions are relative to the image, so preview and export match.
function drawDust(ctx, x0, y0, imgW, imgH, amount, seed) {
  if (!(amount > 0)) return;
  const rand = rng((seed || 7) * 31 + 5);
  const short = Math.min(imgW, imgH);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, imgW, imgH);
  ctx.clip();
  const specks = Math.round(amount * amount * 60 + amount * 6);
  for (let i = 0; i < specks; i++) {
    const cx = x0 + rand() * imgW, cy = y0 + rand() * imgH;
    // Mostly tiny specks, a few larger flecks.
    const big = rand() < 0.12;
    const r = short * (big ? 0.0012 + rand() * 0.0016 : 0.00035 + rand() * 0.0007);
    ctx.fillStyle = `rgba(245,240,230,${0.4 + rand() * 0.45})`;
    for (let j = 0; j < 3; j++) {
      ctx.beginPath();
      ctx.arc(cx + (rand() - 0.5) * r * 1.4, cy + (rand() - 0.5) * r * 1.4, r * (0.5 + rand() * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const hairs = Math.floor(amount * 3 + rand() * amount * 2);
  for (let h = 0; h < hairs; h++) {
    const hx = x0 + rand() * imgW, hy = y0 + rand() * imgH, len = short * (0.03 + rand() * 0.07);
    let a = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(240,235,225,${0.35 + rand() * 0.3})`;
    ctx.lineWidth = Math.max(0.6, short * 0.0004);
    ctx.beginPath();
    let px = hx, py = hy;
    ctx.moveTo(px, py);
    for (let i = 0; i < 14; i++) {
      a += (rand() - 0.5) * 0.7;
      px += Math.cos(a) * len / 14; py += Math.sin(a) * len / 14;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// The orange date imprint of 90s compact cameras: 'YY MM DD, bottom right,
// with the soft glow the LEDs left on the film.
export function dateText(date) {
  const d = date instanceof Date && !isNaN(date) ? date : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `'${p(d.getFullYear() % 100)} ${p(d.getMonth() + 1)} ${p(d.getDate())}`;
}

function drawDateStamp(ctx, x0, y0, imgW, imgH, date) {
  const short = Math.min(imgW, imgH);
  const size = short * 0.042;
  const text = dateText(date);
  ctx.save();
  ctx.font = `600 ${size}px "DSEG7 Classic", "Digital-7", ui-monospace, "DejaVu Sans Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const x = x0 + imgW - short * 0.06, y = y0 + imgH - short * 0.055;
  ctx.globalCompositeOperation = 'screen';
  ctx.shadowColor = 'rgba(255, 110, 20, 0.9)';
  ctx.shadowBlur = size * 0.5;
  ctx.fillStyle = 'rgba(255, 150, 50, 0.85)';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.08}px`;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = size * 0.12;
  ctx.fillStyle = 'rgba(255, 196, 120, 0.75)';
  ctx.fillText(text, x, y);
  ctx.restore();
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
