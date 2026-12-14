// Thumbnails for photos picked on this device (not served by the app).
// RAW files use the camera's embedded JPEG preview, like the app's own thumbnails,
// so they show the in-camera film simulation and appear quickly.

import { kindOf, decode, fit } from './decode.js';

const EDGE = 360;

// Fujifilm RAF files start with a header pointing at a full-size JPEG preview.
async function rafPreview(file) {
  const head = new Uint8Array(await file.slice(0, 100).arrayBuffer());
  if (head.length < 100 || String.fromCharCode(...head.subarray(0, 15)) !== 'FUJIFILMCCD-RAW') return null;
  const dv = new DataView(head.buffer);
  const off = dv.getUint32(84), len = dv.getUint32(88);
  if (!off || !len || off + len > file.size) return null;
  return file.slice(off, off + len, 'image/jpeg');
}

// JPEG streams embedded in other RAW formats; the widest that decodes wins.
async function embeddedJpegs(file, max = 8) {
  const b = new Uint8Array(await file.arrayBuffer());
  const out = [];
  for (let i = 0; i + 3 < b.length && out.length < max; i++) {
    if (b[i] === 0xFF && b[i + 1] === 0xD8 && b[i + 2] === 0xFF) {
      const m = b[i + 3];
      if (m === 0xDB || m === 0xE0 || m === 0xE1 || m === 0xC4 || m === 0xC0) {
        out.push(new Blob([b.subarray(i, Math.min(b.length, i + 16 * 1024 * 1024))], { type: 'image/jpeg' }));
        i += 4096;
      }
    }
  }
  return out;
}

async function bitmapOf(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
}

function toJpeg(source, w, h) {
  const s = Math.min(1, EDGE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
}

/** A small JPEG preview of a local photo, or null if none can be made. */
export async function localThumbnail(file, name) {
  const kind = kindOf(name);
  if (kind === 'heic') {
    const img = fit(await decode(await file.arrayBuffer(), name, 'preview'), EDGE);
    if (img.source) return toJpeg(img.source, img.width, img.height);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
    return toJpeg(c, c.width, c.height);
  }
  let candidates = [file];
  if (kind === 'raw') {
    const raf = await rafPreview(file);
    candidates = raf ? [raf] : await embeddedJpegs(file);
  }
  let best = null;
  for (const c of candidates) {
    const bmp = await bitmapOf(c);
    if (!bmp) continue;
    if (!best || bmp.width > best.width) { best?.close(); best = bmp; } else bmp.close();
    if (best.width >= EDGE * 2) break;
  }
  if (!best) return null;
  try {
    return await toJpeg(best, best.width, best.height);
  } finally {
    best.close();
  }
}
