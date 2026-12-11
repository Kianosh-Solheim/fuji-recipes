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
    // Filed negative carrier: black surround with a slightly irregular, rounded opening.
    const inset = short * 0.006;
    const rad = short * 0.012;
    const x0 = m.l + inset, y0 = m.t + inset, x1 = m.l + imgW - inset, y1 = m.t + imgH - inset;
    const jitter = short * 0.0025;
    const path = new Path2D();
    path.rect(0, 0, W, H);
    const pts = [];
    const edge = (ax, ay, bx, by, nx, ny) => {
      const n = 60;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const j = (rand() - 0.5) * jitter + Math.sin(t * 9 + rand()) * jitter * 0.4;
        pts.push([ax + (bx - ax) * t + nx * j, ay + (by - ay) * t + ny * j]);
      }
    };
    edge(x0 + rad, y0, x1 - rad, y0, 0, 1);
    edge(x1, y0 + rad, x1, y1 - rad, -1, 0);
    edge(x1 - rad, y1, x0 + rad, y1, 0, -1);
    edge(x0, y1 - rad, x0, y0 + rad, 1, 0);
    path.moveTo(pts[0][0], pts[0][1]);
    for (const [px, py] of pts) path.lineTo(px, py);
    path.closePath();
    ctx.fillStyle = '#060606';
    ctx.fill(path, 'evenodd');
    // Faint light fringe where the carrier meets the film.
    ctx.strokeStyle = 'rgba(255,240,220,0.07)';
    ctx.lineWidth = short * 0.002;
    ctx.stroke(path);
  } else if (type === 'strip') {
    drawStrip(ctx, m, imgW, imgH, W, H, opts);
  }
  ctx.restore();
  return { W, H, m };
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
