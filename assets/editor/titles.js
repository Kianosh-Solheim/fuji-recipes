// Video titles: text drawn onto each source frame before the film look, so it
// picks up grain, weave, halation and dirt like titles printed onto film.
// Titles live in the clip's saved edit and can be changed any time.

export const FONTS = [
  { id: 'jost', label: 'Geometric sans', family: 'FL Jost', file: 'jost-latin-700-normal.woff2', weight: 700 },
  { id: 'bebas', label: 'Tall condensed', family: 'FL Bebas', file: 'bebas-neue-latin-400-normal.woff2', weight: 400 },
  { id: 'playfair', label: 'Elegant serif', family: 'FL Playfair', file: 'playfair-display-latin-700-normal.woff2', weight: 700 },
  { id: 'baskerville', label: 'Book serif', family: 'FL Baskerville', file: 'libre-baskerville-latin-400-normal.woff2', weight: 400 },
  { id: 'shrikhand', label: '70s bold', family: 'FL Shrikhand', file: 'shrikhand-latin-400-normal.woff2', weight: 400 },
  { id: 'courier', label: 'Typewriter', family: 'FL Courier', file: 'courier-prime-latin-400-normal.woff2', weight: 400 },
  { id: 'caveat', label: 'Handwritten', family: 'FL Caveat', file: 'caveat-latin-700-normal.woff2', weight: 700 },
];
export const POSITIONS = [['top', 'Top'], ['centre', 'Centre'], ['lower', 'Lower third'], ['bottom', 'Bottom']];
export const COLOURS = { white: [245, 242, 235], cream: [240, 226, 190], yellow: [250, 214, 90] };

let loaded = null;
// Loads the bundled fonts once; resolves when they can be drawn.
export function loadFonts() {
  if (!loaded) {
    loaded = Promise.all(FONTS.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(vendor/fonts/${f.file})`, { weight: String(f.weight) });
        document.fonts.add(await face.load());
      } catch (e) { console.warn('Font failed to load', f.id, e); }
    }));
  }
  return loaded;
}

export function newTitle(time = 0, duration = 4) {
  return {
    id: Math.random().toString(36).slice(2, 9),
    text: 'Title', font: 'jost', size: 0.07, pos: 'lower', colour: 'white',
    start: Math.max(0, +time.toFixed(1)), end: +(time + duration).toFixed(1), shadow: true,
  };
}

// F-Log / F-Log2 encoding, so title colours come out right after log decoding.
function linToLog(l, kind) {
  const P = kind === 'flog'
    ? { a: 0.555556, b: 0.009468, c: 0.344676, d: 0.790453, e: 8.735631, f: 0.092864, cut: 0.00089 }
    : { a: 5.555556, b: 0.064829, c: 0.245281, d: 0.384316, e: 8.799461, f: 0.092864, cut: 0.000889 };
  return l >= P.cut ? P.c * Math.log10(P.a * l + P.b) + P.d : P.e * l + P.f;
}
function encode(rgb, kind) {
  if (kind !== 'flog' && kind !== 'flog2') return rgb;
  return rgb.map((v) => {
    const c = v / 255;
    const lin = (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * 0.9;
    return Math.round(Math.min(1, linToLog(lin, kind)) * 255);
  });
}

// Draws every title visible at time t (seconds) onto a source frame of w x h.
// crop: the edit's crop rectangle (fractions), so positions follow the framing.
export function drawTitles(ctx, w, h, titles, t, kind, crop) {
  if (!titles || !titles.length) return;
  const c = crop || { x: 0, y: 0, w: 1, h: 1 };
  const cx0 = c.x * w, cy0 = c.y * h, cw = c.w * w, ch = c.h * h;
  for (const ti of titles) {
    if (!ti.text || t < ti.start || t > ti.end) continue;
    // Fade in and out over a third of a second.
    const a = Math.min(1, (t - ti.start) / 0.33, (ti.end - t) / 0.33);
    const font = FONTS.find((f) => f.id === ti.font) || FONTS[0];
    const size = Math.max(6, ti.size * ch);
    const y = cy0 + ch * ({ top: 0.12, centre: 0.5, lower: 0.78, bottom: 0.9 }[ti.pos] ?? 0.78);
    const rgb = encode(COLOURS[ti.colour] || COLOURS.white, kind);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = `${font.weight} ${size}px "${font.family}", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = String(ti.text).split('\n');
    const lh = size * 1.15;
    lines.forEach((line, i) => {
      const ly = y + (i - (lines.length - 1) / 2) * lh;
      if (ti.shadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = size * 0.12;
        ctx.shadowOffsetY = size * 0.03;
      }
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      ctx.fillText(line, cx0 + cw / 2, ly, cw * 0.92);
    });
    ctx.restore();
  }
}
