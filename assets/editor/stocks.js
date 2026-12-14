// Film stock models for the Film Lab editor.
//
// Every stock is a set of numbers the WebGL engine turns into a look:
//   sat        saturation in linear light (1 = unchanged)
//   mix        3x3 channel crosstalk applied in linear light (rows = output R, G, B)
//   k          [shadow slope, highlight slope] of the characteristic curve, per stop
//   pivot      exposure (in stops from mid grey) that lands on 50 % output
//   chan       per-channel [pivot offset in stops, slope multiplier] for colour crossover
//   lift       black point per channel (faded blacks), 0..1 display
//   white      white point per channel, 0..1 display
//   shadow / highlight   display-space tints added to the darks / lights
//   grain      { amount, size, colour, rough, shadows }  (shadows: 0 = midtone-heavy, 1 = shadow-heavy)
//   halation   { amount, threshold, radius }  radius as a fraction of image height
//   bloom      { amount, radius }
//   wb         { temp, tint } baked-in white balance shift
//   bw         panchromatic weights for black-and-white stocks
//   tone       display tint for toned monochrome
//
// The names describe looks in the spirit of those films; they are approximations,
// not measured profiles.

const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

const base = {
  sat: 1, mix: I, k: [0.6, 0.6], pivot: 0.35,
  chan: [[0, 1], [0, 1], [0, 1]],
  lift: [0, 0, 0], white: [1, 1, 1],
  shadow: [0, 0, 0], highlight: [0, 0, 0],
  grain: { amount: 0, size: 1, colour: 0.3, rough: 0.5, shadows: 0.3 },
  halation: { amount: 0, threshold: 0.9, radius: 0.0045 },
  bloom: { amount: 0, radius: 0.04 },
  wb: { temp: 0, tint: 0 },
  bw: null, tone: null,
};

function stock(id, name, family, iso, desc, o) {
  return {
    ...base, ...o, id, name, family, iso, desc,
    grain: { ...base.grain, ...(o.grain || {}) },
    halation: { ...base.halation, ...(o.halation || {}) },
    bloom: { ...base.bloom, ...(o.bloom || {}) },
    wb: { ...base.wb, ...(o.wb || {}) },
  };
}

export const FAMILIES = ['Colour negative', 'Cinema', 'Slide', 'Black & white', 'Fujifilm simulations'];

export const STOCKS = [
  stock('neutral', 'Neutral', 'Colour negative', 0, 'Plain development with no film character. Used for comparison.', {
    k: [0.62, 0.62], pivot: 0.3,
  }),

  // ---- Colour negative ----
  stock('portra400', 'Portra 400', 'Colour negative', 400, 'Warm, soft contrast and forgiving skin tones.', {
    sat: 0.9, k: [0.5, 0.52], pivot: 0.3,
    mix: [[1.04, -0.02, -0.02], [-0.01, 1.02, -0.01], [-0.02, -0.04, 1.06]],
    chan: [[-0.06, 1], [0, 1], [0.1, 0.96]],
    lift: [0.025, 0.026, 0.032], white: [0.98, 0.97, 0.94],
    shadow: [-0.006, 0.004, 0.016], highlight: [0.022, 0.01, -0.016],
    grain: { amount: 0.55, size: 1, colour: 0.35 },
    halation: { amount: 0.12 },
  }),
  stock('portra160', 'Portra 160', 'Colour negative', 160, 'Gentle, pastel and very fine grain.', {
    sat: 0.84, k: [0.48, 0.5], pivot: 0.25,
    chan: [[-0.04, 1], [0, 1], [0.06, 0.97]],
    lift: [0.03, 0.031, 0.036], white: [0.98, 0.975, 0.955],
    shadow: [-0.004, 0.004, 0.012], highlight: [0.016, 0.008, -0.01],
    grain: { amount: 0.32, size: 0.8, colour: 0.3 },
    halation: { amount: 0.08 },
  }),
  stock('ektar100', 'Ektar 100', 'Colour negative', 100, 'Punchy saturation, deep blue skies, vivid reds.', {
    sat: 1.32, k: [0.64, 0.6], pivot: 0.3,
    mix: [[1.1, -0.06, -0.04], [-0.03, 1.06, -0.03], [-0.03, -0.07, 1.1]],
    chan: [[-0.03, 1.02], [0, 1], [0.04, 1.04]],
    lift: [0.008, 0.008, 0.012],
    shadow: [0, 0, 0.012], highlight: [0.012, 0.004, -0.01],
    grain: { amount: 0.22, size: 0.75, colour: 0.3 },
    halation: { amount: 0.08 },
  }),
  stock('gold200', 'Gold 200', 'Colour negative', 200, 'Golden, nostalgic warmth with yellow highlights.', {
    sat: 1.08, k: [0.56, 0.54], pivot: 0.3,
    mix: [[1.05, 0, -0.05], [0.02, 1.02, -0.04], [-0.04, -0.02, 1.0]],
    chan: [[-0.08, 1], [-0.03, 1], [0.16, 0.95]],
    lift: [0.03, 0.026, 0.022], white: [0.99, 0.97, 0.9],
    shadow: [0.006, 0, -0.004], highlight: [0.03, 0.018, -0.03],
    grain: { amount: 0.55, size: 1, colour: 0.4 },
    halation: { amount: 0.15 },
  }),
  stock('superia400', 'Superia 400', 'Colour negative', 400, 'Cool, green-leaning shadows and crisp everyday colour.', {
    sat: 1.06, k: [0.58, 0.56], pivot: 0.32,
    mix: [[1.03, -0.01, -0.02], [-0.02, 1.05, -0.03], [-0.02, 0.02, 1.0]],
    chan: [[0.02, 1], [-0.04, 1], [0.02, 1.02]],
    lift: [0.018, 0.026, 0.026],
    shadow: [-0.01, 0.014, 0.004], highlight: [0.004, 0.006, -0.006],
    grain: { amount: 0.65, size: 1.05, colour: 0.45 },
    halation: { amount: 0.12 },
  }),
  stock('pro400h', 'Pro 400H', 'Colour negative', 400, 'Airy pastels with mint highlights; loves overexposure.', {
    sat: 0.86, k: [0.48, 0.46], pivot: 0.15,
    mix: [[1.0, 0.02, -0.02], [-0.02, 1.04, -0.02], [-0.02, 0.03, 0.99]],
    chan: [[0.03, 1], [-0.03, 1], [-0.02, 1]],
    lift: [0.032, 0.04, 0.044], white: [0.97, 0.985, 0.975],
    shadow: [-0.006, 0.006, 0.01], highlight: [-0.004, 0.012, 0.004],
    grain: { amount: 0.5, size: 0.95, colour: 0.35 },
    halation: { amount: 0.1 },
  }),
  stock('colorplus200', 'ColorPlus 200', 'Colour negative', 200, 'Budget-film warmth: amber cast, loose shadows, visible grain.', {
    sat: 1.0, k: [0.54, 0.52], pivot: 0.32,
    chan: [[-0.06, 1], [-0.02, 1], [0.14, 0.94]],
    lift: [0.04, 0.034, 0.03], white: [0.98, 0.955, 0.9],
    shadow: [0.008, 0.002, -0.006], highlight: [0.026, 0.012, -0.03],
    grain: { amount: 0.75, size: 1.1, colour: 0.4, rough: 0.6 },
    halation: { amount: 0.18 },
  }),

  stock('disposable', 'Disposable 400', 'Colour negative', 400, '2000s single-use camera: punchy, green-leaning shadows, harsh highlights, plastic lens.', {
    sat: 1.12, k: [0.66, 0.7], pivot: 0.38,
    mix: [[1.04, -0.02, -0.02], [-0.03, 1.07, -0.04], [-0.03, 0.03, 0.98]],
    chan: [[0.02, 1.02], [-0.05, 1], [0.03, 1.04]],
    lift: [0.02, 0.03, 0.03], white: [0.99, 0.99, 0.96],
    shadow: [-0.012, 0.016, 0.006], highlight: [0.01, 0.008, -0.01],
    grain: { amount: 0.8, size: 1.15, colour: 0.45, rough: 0.6 },
    halation: { amount: 0.15 },
  }),

  // ---- Cinema ----
  stock('vision500t', 'Vision3 500T', 'Cinema', 500, 'Modern cinema negative: low contrast, rich shadows, gentle halation.', {
    sat: 0.94, k: [0.46, 0.5], pivot: 0.3,
    mix: [[1.04, -0.02, -0.02], [-0.02, 1.03, -0.01], [-0.01, -0.03, 1.04]],
    chan: [[-0.03, 1], [0, 1], [0.04, 0.98]],
    lift: [0.03, 0.032, 0.036], white: [0.97, 0.965, 0.95],
    shadow: [-0.01, 0.006, 0.014], highlight: [0.02, 0.008, -0.014],
    grain: { amount: 0.6, size: 1.05, colour: 0.4 },
    halation: { amount: 0.35, radius: 0.005 },
    bloom: { amount: 0.05 },
  }),
  stock('cinestill800t', 'CineStill 800T', 'Cinema', 800, 'Tungsten-balanced night film with red halation around lights.', {
    sat: 1.02, k: [0.52, 0.54], pivot: 0.3,
    mix: [[1.02, 0, -0.02], [-0.02, 1.04, -0.02], [-0.02, 0, 1.04]],
    chan: [[0.02, 1], [0, 1], [-0.04, 1.02]],
    lift: [0.02, 0.028, 0.036],
    shadow: [-0.01, 0.004, 0.012], highlight: [0.012, 0.004, -0.004],
    grain: { amount: 0.8, size: 1.15, colour: 0.4 },
    halation: { amount: 1.0, threshold: 0.7, radius: 0.0055 },
    bloom: { amount: 0.08 },
    wb: { temp: -0.12, tint: 0 },
  }),
  stock('eastman1970', '1970s Print', 'Cinema', 100, 'Warm, faded 1970s release print: amber lights, soft blacks, heavy grain.', {
    sat: 0.82, k: [0.46, 0.5], pivot: 0.25,
    mix: [[1.04, 0.0, -0.04], [0.02, 1.0, -0.02], [-0.02, 0.04, 0.98]],
    chan: [[-0.08, 0.98], [-0.02, 1], [0.14, 0.94]],
    lift: [0.06, 0.05, 0.045], white: [0.96, 0.93, 0.85],
    shadow: [0.006, 0.0, 0.006], highlight: [0.03, 0.016, -0.03],
    grain: { amount: 0.95, size: 1.35, colour: 0.45, rough: 0.6 },
    halation: { amount: 0.3, radius: 0.0055 },
    bloom: { amount: 0.07 },
  }),
  stock('feature70', '70s Feature', 'Cinema', 100, 'Early-70s feature film: 5247-era negative printed for release. Warm, saturated, deep shadows, fine grain, low range. The look The Holdovers recreated.', {
    sat: 1.12, k: [0.7, 0.62], pivot: 0.36,
    mix: [[1.06, -0.02, -0.04], [0.0, 1.02, -0.02], [-0.03, -0.02, 1.05]],
    chan: [[-0.05, 1.0], [0.0, 1.0], [0.06, 0.97]],
    lift: [0.018, 0.016, 0.02], white: [0.96, 0.94, 0.88],
    shadow: [-0.006, 0.004, 0.01], highlight: [0.024, 0.012, -0.02],
    grain: { amount: 0.55, size: 0.9, colour: 0.3, rough: 0.45 },
    halation: { amount: 0.35, radius: 0.005 },
    bloom: { amount: 0.05 },
  }),
  stock('print35', '35mm Print', 'Cinema', 0, 'Projected 35mm release print: dense blacks, punchy contrast, rich reds, teal-leaning shadows.', {
    sat: 1.1, k: [0.82, 0.7], pivot: 0.4,
    mix: [[1.05, -0.03, -0.02], [-0.02, 1.03, -0.01], [-0.02, -0.01, 1.03]],
    chan: [[-0.02, 1.02], [0.0, 1.0], [0.03, 1.0]],
    lift: [0.006, 0.008, 0.012], white: [0.97, 0.96, 0.93],
    shadow: [-0.01, 0.004, 0.012], highlight: [0.016, 0.008, -0.012],
    grain: { amount: 0.5, size: 1.0, colour: 0.3, rough: 0.5 },
    halation: { amount: 0.25, radius: 0.005 },
    bloom: { amount: 0.04 },
  }),
  stock('bleach', 'Bleach Bypass', 'Cinema', 200, 'Silver retained: muted colour, hard contrast, metallic highlights.', {
    sat: 0.45, k: [0.78, 0.72], pivot: 0.35,
    lift: [0.006, 0.008, 0.01], shadow: [-0.004, 0.002, 0.008],
    grain: { amount: 0.7, size: 1.1, colour: 0.15, rough: 0.6 },
  }),

  // ---- Slide ----
  stock('kodachrome64', 'Kodachrome 64', 'Slide', 64, 'Deep blacks, warm reds and that classic saturated sky.', {
    sat: 1.2, k: [0.82, 0.74], pivot: 0.45,
    mix: [[1.1, -0.06, -0.04], [-0.03, 1.04, -0.01], [-0.06, -0.02, 1.08]],
    chan: [[-0.06, 1], [0, 1], [0.03, 1.04]],
    shadow: [0.004, -0.004, 0.006], highlight: [0.018, 0.01, -0.016],
    grain: { amount: 0.28, size: 0.8, colour: 0.3, shadows: 0.7 },
    halation: { amount: 0.05 },
  }),
  stock('e100', 'Ektachrome E100', 'Slide', 100, 'Clean, slightly cool transparency with crisp contrast.', {
    sat: 1.14, k: [0.76, 0.72], pivot: 0.4,
    mix: [[1.02, -0.02, 0], [-0.01, 1.02, -0.01], [0, -0.02, 1.04]],
    chan: [[0.02, 1], [0, 1], [-0.03, 1]],
    shadow: [-0.004, 0, 0.01], highlight: [-0.002, 0.002, 0.006],
    grain: { amount: 0.22, size: 0.75, colour: 0.3, shadows: 0.7 },
    halation: { amount: 0.05 },
  }),
  stock('xpro', 'Cross-processed', 'Slide', 100, 'Slide film in negative chemistry: yellow-green highlights, blue blacks, wild contrast.', {
    sat: 1.3, k: [0.85, 0.7], pivot: 0.2,
    mix: [[1.08, 0.02, -0.1], [0.0, 1.1, -0.1], [-0.06, 0.0, 0.9]],
    chan: [[-0.1, 1.1], [-0.12, 1.05], [0.25, 0.8]],
    lift: [0.0, 0.01, 0.07], white: [1, 1, 0.86],
    shadow: [-0.01, 0, 0.03], highlight: [0.01, 0.03, -0.04],
    grain: { amount: 0.5, size: 1, colour: 0.5 },
    halation: { amount: 0.1 },
  }),

  // ---- Black & white ----
  stock('trix400', 'Tri-X 400', 'Black & white', 400, 'Gritty, punchy classic with bold grain.', {
    bw: [0.3, 0.55, 0.15], k: [0.7, 0.62], pivot: 0.35,
    lift: [0.012, 0.012, 0.012],
    grain: { amount: 1.0, size: 1.2, colour: 0, rough: 0.65 },
    halation: { amount: 0.06, threshold: 1.0 },
  }),
  stock('hp5', 'HP5 Plus', 'Black & white', 400, 'Softer, wider tonal range and gentle grain.', {
    bw: [0.28, 0.56, 0.16], k: [0.58, 0.55], pivot: 0.3,
    lift: [0.02, 0.02, 0.02], white: [0.97, 0.97, 0.97],
    grain: { amount: 0.85, size: 1.15, colour: 0, rough: 0.5 },
  }),
  stock('tmax100', 'T-Max 100', 'Black & white', 100, 'Modern tabular grain: smooth, sharp and clean.', {
    bw: [0.27, 0.58, 0.15], k: [0.64, 0.6], pivot: 0.35,
    grain: { amount: 0.3, size: 0.75, colour: 0, rough: 0.3 },
  }),
  stock('delta3200', 'Delta 3200', 'Black & white', 3200, 'Pushed low-light look with heavy, soft grain.', {
    bw: [0.32, 0.53, 0.15], k: [0.56, 0.58], pivot: 0.15,
    lift: [0.035, 0.035, 0.035], white: [0.97, 0.97, 0.97],
    grain: { amount: 1.6, size: 1.6, colour: 0, rough: 0.7 },
    halation: { amount: 0.05 },
  }),
  stock('sepia', 'Sepia Print', 'Black & white', 100, 'Warm-toned fibre print.', {
    bw: [0.3, 0.55, 0.15], k: [0.6, 0.56], pivot: 0.3,
    lift: [0.04, 0.03, 0.02], white: [0.97, 0.93, 0.84],
    tone: [0.1, 0.02, -0.12],
    grain: { amount: 0.5, size: 1, colour: 0 },
  }),

  // ---- Fujifilm simulations (used to apply recipes) ----
  stock('fj-provia', 'Provia', 'Fujifilm simulations', 0, 'Standard: balanced colour and contrast.', {
    sat: 1.06, k: [0.66, 0.62], pivot: 0.33,
  }),
  stock('fj-velvia', 'Velvia', 'Fujifilm simulations', 0, 'Vivid: high saturation and contrast.', {
    sat: 1.42, k: [0.8, 0.72], pivot: 0.42,
    mix: [[1.06, -0.04, -0.02], [-0.04, 1.08, -0.04], [-0.02, -0.04, 1.06]],
    shadow: [0.004, -0.004, 0.006],
  }),
  stock('fj-astia', 'Astia', 'Fujifilm simulations', 0, 'Soft: gentle contrast, flattering skin, bright colour.', {
    sat: 1.12, k: [0.6, 0.52], pivot: 0.3,
    highlight: [0.006, 0.002, -0.002],
  }),
  stock('fj-classic-chrome', 'Classic Chrome', 'Fujifilm simulations', 0, 'Muted documentary colour with firm shadows.', {
    sat: 0.78, k: [0.7, 0.58], pivot: 0.38,
    mix: [[1.02, 0.0, -0.02], [-0.02, 1.02, 0.0], [-0.02, 0.04, 0.98]],
    chan: [[0.0, 1], [0.0, 1], [0.03, 1]],
    shadow: [-0.004, 0.0, 0.006], highlight: [0.008, 0.006, -0.004],
  }),
  stock('fj-reala-ace', 'Reala Ace', 'Fujifilm simulations', 0, 'True-to-life colour with crisp tonality.', {
    sat: 1.05, k: [0.66, 0.6], pivot: 0.33,
  }),
  stock('fj-pro-neg-hi', 'Pro Neg. Hi', 'Fujifilm simulations', 0, 'Portrait negative with a little more contrast.', {
    sat: 0.98, k: [0.64, 0.58], pivot: 0.33,
    highlight: [0.006, 0.002, -0.004],
  }),
  stock('fj-pro-neg-std', 'Pro Neg. Std', 'Fujifilm simulations', 0, 'Soft portrait negative.', {
    sat: 0.92, k: [0.54, 0.52], pivot: 0.3,
  }),
  stock('fj-classic-neg', 'Classic Negative', 'Fujifilm simulations', 0, 'Hard tonality, teal shadows and warm-magenta highlights.', {
    sat: 0.92, k: [0.74, 0.62], pivot: 0.38,
    mix: [[1.02, 0.02, -0.04], [-0.02, 1.0, 0.02], [-0.04, 0.06, 0.98]],
    chan: [[0.04, 1.04], [-0.02, 1], [-0.02, 0.96]],
    lift: [0.006, 0.012, 0.014],
    shadow: [-0.014, 0.01, 0.014], highlight: [0.018, 0.004, -0.006],
  }),
  stock('fj-nostalgic-neg', 'Nostalgic Neg.', 'Fujifilm simulations', 0, 'Amber highlights and rich, soft shadows.', {
    sat: 1.0, k: [0.6, 0.54], pivot: 0.3,
    chan: [[-0.04, 1], [-0.01, 1], [0.08, 0.96]],
    shadow: [0.004, 0, 0], highlight: [0.024, 0.012, -0.022],
  }),
  stock('fj-eterna', 'Eterna', 'Fujifilm simulations', 0, 'Cinema: low saturation, soft contrast, deep shadow detail.', {
    sat: 0.74, k: [0.46, 0.5], pivot: 0.28,
    mix: [[1.0, 0.02, -0.02], [-0.02, 1.02, 0.0], [-0.02, 0.04, 0.98]],
    lift: [0.024, 0.028, 0.03],
    shadow: [-0.008, 0.006, 0.01], highlight: [0.008, 0.004, -0.006],
  }),
  stock('fj-eterna-bb', 'Eterna Bleach Bypass', 'Fujifilm simulations', 0, 'Desaturated, high-contrast cinema look.', {
    sat: 0.38, k: [0.8, 0.72], pivot: 0.36,
  }),
  stock('fj-acros', 'Acros', 'Fujifilm simulations', 0, 'Fine-grained monochrome with rich tonality.', {
    bw: [0.34, 0.52, 0.14], k: [0.68, 0.6], pivot: 0.35,
    grain: { amount: 0.25, size: 0.8, colour: 0 },
  }),
  stock('fj-monochrome', 'Monochrome', 'Fujifilm simulations', 0, 'Standard black and white.', {
    bw: [0.2126, 0.7152, 0.0722], k: [0.62, 0.6], pivot: 0.33,
  }),
  stock('fj-sepia', 'Sepia', 'Fujifilm simulations', 0, 'Sepia-toned monochrome.', {
    bw: [0.2126, 0.7152, 0.0722], k: [0.6, 0.58], pivot: 0.3,
    tone: [0.08, 0.02, -0.1], white: [0.98, 0.95, 0.88],
  }),
];

export const STOCK_BY_ID = Object.fromEntries(STOCKS.map((s) => [s.id, s]));

// Recipe film_simulation names (as in the Fuji Recipes app) mapped to stocks.
const SIM_MAP = {
  'provia': 'fj-provia', 'velvia': 'fj-velvia', 'astia': 'fj-astia',
  'classic chrome': 'fj-classic-chrome', 'reala ace': 'fj-reala-ace',
  'pro neg. hi': 'fj-pro-neg-hi', 'pro neg. std': 'fj-pro-neg-std',
  'classic negative': 'fj-classic-neg', 'nostalgic neg.': 'fj-nostalgic-neg',
  'eterna': 'fj-eterna', 'eterna bleach bypass': 'fj-eterna-bb',
  'acros': 'fj-acros', 'monochrome': 'fj-monochrome', 'sepia': 'fj-sepia',
};

export function stockForSimulation(name) {
  const key = String(name || '').trim().toLowerCase();
  if (SIM_MAP[key]) return SIM_MAP[key];
  // Tolerate variants such as "Acros + R" or "Classic Neg".
  for (const [k, v] of Object.entries(SIM_MAP)) {
    if (key.startsWith(k.replace('.', ''))) return v;
  }
  if (key.startsWith('acros')) return 'fj-acros';
  if (key.startsWith('monochrome')) return 'fj-monochrome';
  if (key.startsWith('classic neg')) return 'fj-classic-neg';
  if (key.startsWith('nostalgic')) return 'fj-nostalgic-neg';
  return null;
}

// Settings that follow the chosen stock until the user moves them.
export const STOCK_LINKED = ['grain', 'grainColour', 'halation', 'bloom'];

export function stockDefaults(stockId) {
  const s = STOCK_BY_ID[stockId] || STOCK_BY_ID.neutral;
  return {
    grain: s.grain.amount, grainColour: s.grain.colour,
    halation: s.halation.amount, bloom: s.bloom.amount,
  };
}

// Default user adjustments. grain, grainColour, halation and bloom are absolute
// amounts that start at the stock's own values; grainSize is a multiplier.
export function defaultParams(stockId = 'portra400') {
  return {
    stock: stockId,
    exposure: 0, temp: 0, tint: 0,
    contrast: 0, highlights: 0, shadows: 0, saturation: 0, fade: 0,
    ...stockDefaults(stockId),
    grainSize: 1, grainRough: 0, glowThreshold: 0,
    sharpen: 0, clarity: 0, soften: 0, denoise: 0.5, shadowGrain: 1, mud: 0.5,
    vignette: 0, dust: 0, frame: 'none', bwFilter: 'none',
    leak: 0, leakPos: 0.12, leakSize: 0.5, leakColour: 'amber',
    dateStamp: false, variation: 0, era: null,
    weave: 0, flicker: 0, dirt: 0, profile: 'auto',
    stampStyle: 'led', stampFormat: 'ymd', stampColour: 'orange',
    falloff: 0, fringe: 0, aged: 0, opticalSound: 0, cadence24: false, rollFlash: false, format: 'none',
    titles: [],
    crop: { x: 0, y: 0, w: 1, h: 1 }, angle: 0, aspect: 'free',
    touched: [],
  };
}

function parseNum(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  const frac = s.match(/^([+-]?\d+)?\s*([+-]?\d+)\/(\d+)$/);
  if (frac) {
    const whole = frac[1] ? parseFloat(frac[1]) : 0;
    const n = parseFloat(frac[2]) / parseFloat(frac[3]);
    return whole + (whole < 0 ? -Math.abs(n) : n);
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

// Turns a Fuji Recipes recipe (settings map) into editor params.
// White balance mode and exposure compensation are left alone: a RAW file
// already carries the white balance and exposure it was shot with.
export function paramsFromRecipe(settings, current) {
  const st = stockForSimulation(settings.film_simulation) || 'fj-provia';
  const p = { ...defaultParams(st), frame: current?.frame ?? 'none' };
  const grain = String(settings.grain_effect || '').toLowerCase();
  const size = String(settings.grain_size || '').toLowerCase();
  // Fuji simulations carry no grain of their own; the recipe's grain setting supplies it.
  p.grain = grain.includes('strong') ? 0.8 : grain.includes('weak') ? 0.45 : 0;
  p.grainColour = 0.25;
  p.grainSize = size.includes('large') ? 1.45 : 1;
  p.touched = ['grain', 'grainColour'];
  const r = parseNum(settings.wb_shift_red) || 0;
  const b = parseNum(settings.wb_shift_blue) || 0;
  p.temp = clamp((r - b) * 0.035, -1, 1);
  p.tint = clamp((r + b) * 0.03, -1, 1);
  p.highlights = clamp(parseNum(settings.highlights) || 0, -2, 4);
  p.shadows = clamp(parseNum(settings.shadows) || 0, -2, 4);
  p.saturation = clamp((parseNum(settings.colour) || 0) * 0.08, -1, 1);
  // Camera sharpness -4..+4 and clarity -5..+5.
  const sh = parseNum(settings.sharpness);
  if (sh != null) p.sharpen = clamp(0.3 + sh * 0.075, 0, 1);
  const cl = parseNum(settings.clarity);
  if (cl != null) p.clarity = clamp(cl * 0.12, -1, 1);
  // Geometry and finishing touches belong to the photo, not the recipe.
  if (current) {
    for (const k of ['crop', 'angle', 'aspect', 'dust', 'dateStamp', 'exposure']) {
      if (current[k] !== undefined) p[k] = current[k];
    }
  }
  return p;
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

// Black-and-white contrast filters: multipliers on the panchromatic weights.
export const BW_FILTERS = {
  none: [1, 1, 1],
  yellow: [1.15, 1.05, 0.45],
  orange: [1.4, 0.95, 0.25],
  red: [1.9, 0.6, 0.1],
  green: [0.65, 1.35, 0.55],
};

// Resolves stock + user params into the numbers the shader needs.
export function resolve(params) {
  const s = STOCK_BY_ID[params.stock] || STOCK_BY_ID.neutral;
  const sat = s.sat * (1 + params.saturation) * (1 - 0.18 * Math.min(1, params.aged || 0));
  const cMul = Math.pow(2, params.contrast * 0.6) * (1 - 0.1 * Math.min(1, params.aged || 0));
  const kLo = s.k[0] * cMul * (1 + 0.1 * params.shadows);
  const kHi = s.k[1] * cMul * (1 + 0.1 * params.highlights);
  const fade = params.fade;
  // Aged negative: decades in a can yellow the base and fade the dyes, so blacks
  // turn warm and lifted, whites lose blue, contrast and colour sink a little.
  const aged = Math.min(1, Math.max(0, params.aged || 0));
  const lift = s.lift.map((v, i) => v + fade * 0.11 + aged * [0.03, 0.024, 0.006][i]);
  const white = s.white.map((v, i) => v - fade * 0.035 - aged * [0, 0.02, 0.085][i]);
  let bw = null;
  if (s.bw) {
    const f = BW_FILTERS[params.bwFilter] || BW_FILTERS.none;
    const w = s.bw.map((v, i) => v * f[i]);
    const sum = w[0] + w[1] + w[2];
    bw = w.map((v) => v / sum);
  }
  return {
    stock: s,
    sat, mix: s.mix, kLo, kHi, pivot: s.pivot,
    chan: s.chan, lift, white,
    shadow: s.shadow, highlight: s.highlight,
    bw, tone: s.tone,
    exposure: params.exposure,
    temp: params.temp + s.wb.temp, tint: params.tint + s.wb.tint,
    grain: {
      amount: params.grain,
      size: s.grain.size * params.grainSize,
      colour: Math.min(1, Math.max(0, params.grainColour)),
      rough: Math.min(1, Math.max(0, s.grain.rough + params.grainRough)),
      shadows: s.grain.shadows,
    },
    halation: {
      amount: params.halation,
      threshold: s.halation.threshold * Math.pow(2, params.glowThreshold),
      radius: s.halation.radius,
    },
    bloom: {
      amount: params.bloom,
      radius: s.bloom.radius,
      threshold: s.halation.threshold * 0.6 * Math.pow(2, params.glowThreshold),
    },
    vignette: params.vignette,
    sharpen: params.sharpen || 0,
    soften: params.soften || 0,
    denoise: params.denoise ?? 0.5,
    falloff: params.falloff || 0,
    fringe: params.fringe || 0,
    shadowGrain: params.shadowGrain ?? 1,
    // Thin-negative floor in stops below mid grey. Slides keep deep, clean blacks.
    floorEv: (s.family === 'Slide' ? -7.5 : -6.5) + 2.8 * (params.mud ?? 0.5),
    clarity: params.clarity || 0,
    leak: {
      amount: params.leak || 0,
      position: params.leakPos ?? 0.12,
      size: params.leakSize ?? 0.5,
      colour: params.leakColour || 'amber',
    },
  };
}
