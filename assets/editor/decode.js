// Turns photo files into pixel buffers the engine can use.
// RAW files go through LibRaw (WebAssembly), HEIC/HEIF through libheif,
// and everything else through the browser's own decoder.

const RAW_EXT = new Set([
  'raf', 'dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'orf', 'rw2',
  'pef', 'srw', 'x3f', '3fr', 'iiq', 'erf', 'kdc', 'mrw', 'raw', 'rwl', 'mos', 'mef',
]);
const HEIC_EXT = new Set(['heic', 'heif', 'hif']);
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'avif', 'gif', 'bmp']);

export function kindOf(name) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (RAW_EXT.has(ext)) return 'raw';
  if (HEIC_EXT.has(ext)) return 'heic';
  if (IMG_EXT.has(ext)) return 'image';
  return null;
}

let LibRawClass = null;
async function libraw() {
  if (!LibRawClass) LibRawClass = (await import('./vendor/libraw/index.js')).default;
  return new LibRawClass();
}

// Develops a RAW file to linear 16-bit RGB with the camera's white balance.
// half: decode at half size (much faster; used for the preview).
export async function decodeRaw(bytes, { half, fast }) {
  const lr = await libraw();
  try {
    await lr.open(new Uint8Array(bytes), {
      useCameraWb: true,
      noAutoBright: true,
      outputBps: 16,
      gamm: [1, 1],
      outputColor: 1,
      halfSize: !!half,
      // Quality 3 runs three X-Trans/AHD passes; 2 runs one (about 3x faster on X-Trans).
      userQual: half ? 0 : fast ? 2 : 3,
      // Blend clipped channels instead of clipping to flat white: gentler highlights.
      highlight: 2,
      // One median pass on the colour differences removes the sensor's red/green
      // speckle in dark areas, which otherwise reads as digital noise under the grain.
      medPasses: 1,
    });
    const meta = await lr.metadata().catch(() => ({}));
    const img = await lr.imageData();
    if (!img || !img.data) throw new Error('LibRaw returned no image.');
    let data = img.data;
    if (!(data instanceof Uint16Array)) {
      data = new Uint16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));
    }
    if (img.colors !== 3) throw new Error(`Unexpected ${img.colors}-channel RAW output.`);
    // Full-resolution size, so grain can be sized to it even from a half-size preview.
    let full = { w: img.width * (half ? 2 : 1), h: img.height * (half ? 2 : 1) };
    if (meta && meta.width && meta.height) {
      const rot = meta.flip === 5 || meta.flip === 6;
      const fw = rot ? meta.height : meta.width, fh = rot ? meta.width : meta.height;
      if ((fw >= fh) === (img.width >= img.height)) full = { w: fw, h: fh };
    }
    return { kind: 'linear16', width: img.width, height: img.height, data, full, meta: summarise(meta) };
  } finally {
    lr.dispose();
  }
}

function summarise(m) {
  if (!m) return {};
  const shutter = m.shutter > 0 ? (m.shutter >= 0.5 ? `${+m.shutter.toFixed(1)}s` : `1/${Math.round(1 / m.shutter)}`) : '';
  return {
    camera: [m.camera_make, m.camera_model].filter(Boolean).join(' '),
    iso: m.iso_speed ? `ISO ${Math.round(m.iso_speed)}` : '',
    shutter,
    aperture: m.aperture ? `f/${+m.aperture.toFixed(1)}` : '',
    focal: m.focal_len ? `${Math.round(m.focal_len)}mm` : '',
    date: m.timestamp instanceof Date && !isNaN(m.timestamp) && m.timestamp.getFullYear() > 1990 ? m.timestamp : null,
  };
}

let heifModule = null;
async function heif() {
  if (!heifModule) {
    const mod = await import('./vendor/libheif/libheif-bundle.mjs');
    let lib = mod.default();
    if (lib && typeof lib.then === 'function') lib = await lib;
    heifModule = lib;
  }
  return heifModule;
}

export async function decodeHeic(bytes) {
  const lib = await heif();
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(new Uint8Array(bytes));
  if (!images || !images.length) throw new Error('No image found in the HEIF file.');
  const image = images[0];
  const width = image.get_width(), height = image.get_height();
  const out = { data: new Uint8ClampedArray(width * height * 4), width, height };
  await new Promise((res, rej) => image.display(out, (d) => (d ? res() : rej(new Error('HEIF decoding failed.')))));
  for (const im of images) im.free?.();
  return { kind: 'srgb8', width, height, data: out.data, meta: {} };
}

export async function decodeImage(bytes, type) {
  const blob = new Blob([bytes], { type: type || 'image/jpeg' });
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  return { kind: 'srgb8', width: bmp.width, height: bmp.height, source: bmp, meta: {} };
}

// Decodes a file. mode 'preview' favours speed; 'full' gives the full resolution.
export async function decode(bytes, name, mode) {
  const kind = kindOf(name);
  if (kind === 'raw') return decodeRaw(bytes, { half: mode === 'preview' });
  if (kind === 'heic') return decodeHeic(bytes);
  return decodeImage(bytes);
}

// Box-downscales a linear16 image so its long edge is at most maxEdge.
export function downscale16(img, maxEdge) {
  const f = Math.ceil(Math.max(img.width, img.height) / maxEdge);
  if (f <= 1) return img;
  const w = Math.floor(img.width / f), h = Math.floor(img.height / f);
  const out = new Uint16Array(w * h * 3);
  const src = img.data, W = img.width, n = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * W + x * f) * 3;
        for (let dx = 0; dx < f; dx++, i += 3) { r += src[i]; g += src[i + 1]; b += src[i + 2]; }
      }
      const o = (y * w + x) * 3;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return { ...img, width: w, height: h, data: out };
}

// Scales an srgb8 image to a canvas with the given long edge (or keeps size).
export function scaleSrgb(img, maxEdge) {
  const s = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (img.source) {
    ctx.drawImage(img.source, 0, 0, w, h);
  } else {
    const full = document.createElement('canvas');
    full.width = img.width; full.height = img.height;
    full.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
    ctx.drawImage(full, 0, 0, w, h);
  }
  return { kind: 'srgb8', width: w, height: h, source: c, meta: img.meta };
}

// Scales any decoded image to fit maxEdge (for previews and scaled exports).
export function fit(img, maxEdge) {
  if (Math.max(img.width, img.height) <= maxEdge) return img;
  return img.kind === 'linear16' ? downscale16(img, maxEdge) : scaleSrgb(img, maxEdge);
}

// Suggests an exposure (EV) that puts the image's average brightness near mid grey.
export function autoExposure(img, baseline) {
  if (img.kind !== 'linear16') return 0;
  const d = img.data;
  const step = Math.max(1, Math.floor(d.length / 3 / 40000)) * 3;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += step) {
    const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 65535;
    sum += Math.log2(Math.max(l, 1e-4));
    n++;
  }
  const mean = sum / n + baseline;
  return Math.max(-3, Math.min(4, Math.log2(0.14) - mean));
}
