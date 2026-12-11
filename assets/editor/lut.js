// The look as a 3D LUT (.cube), for Resolve, Premiere, Final Cut or LumaFusion.
// Only the colour part travels: stock, exposure, warmth, curve, fade, tints.
// Grain, halation, softness, vignette and the other effects that depend on a
// pixel's neighbours or its place in the frame can't live in a LUT and are left out.

const B = 4;   // each lattice point is a 4 x 4 block; the centre is averaged so dither cancels

export const LUT_INPUTS = [
  ['rec709', 'Rec.709 (normal video)', 'srgb8'],
  ['flog2', 'F-Log2', 'flog2'],
  ['flog', 'F-Log', 'flog'],
];

export function makeCube(engine, params, input = 'rec709', N = 33, title = 'Film Lab') {
  const kind = (LUT_INPUTS.find((x) => x[0] === input) || LUT_INPUTS[0])[2];
  const W = N * N * B, H = N * B;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const q = (i) => Math.round((i / (N - 1)) * 255);
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        const x0 = (g * N + r) * B, y0 = b * B;
        for (let dy = 0; dy < B; dy++) {
          for (let dx = 0; dx < B; dx++) {
            const o = ((y0 + dy) * W + x0 + dx) * 4;
            img.data[o] = q(r); img.data[o + 1] = q(g); img.data[o + 2] = q(b); img.data[o + 3] = 255;
          }
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const p = {
    ...params,
    grain: 0, vignette: 0, halation: 0, bloom: 0, leak: 0, falloff: 0, fringe: 0,
    soften: 0, sharpen: 0, clarity: 0, dust: 0, frame: 'none', dateStamp: false,
    crop: { x: 0, y: 0, w: 1, h: 1 }, angle: 0, aspect: 'free', weave: 0, flicker: 0, dirt: 0,
  };
  const src = engine.upload({ kind, width: W, height: H, source: c });
  const seed = engine.seed;
  const out = engine.renderToImageData(src, p, H);
  engine.release(src);
  engine.seed = seed;

  const lines = [
    `TITLE "${title.replace(/"/g, "'")}"`,
    `# Film Lab look for ${LUT_INPUTS.find((x) => x[0] === input)?.[1] || input} input, Rec.709 output.`,
    '# Colour only: add grain, halation and softness in your editor if you want them.',
    `LUT_3D_SIZE ${N}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
  ];
  const d = out.data;
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        const x0 = (g * N + r) * B + 1, y0 = b * B + 1;
        const acc = [0, 0, 0];
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const o = ((y0 + dy) * W + x0 + dx) * 4;
            acc[0] += d[o]; acc[1] += d[o + 1]; acc[2] += d[o + 2];
          }
        }
        lines.push(acc.map((v) => (v / 4 / 255).toFixed(5)).join(' '));
      }
    }
  }
  return lines.join('\n') + '\n';
}
