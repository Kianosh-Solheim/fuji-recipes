// Short explanations behind the ⓘ buttons. Keys are slider keys or section names.
export const INFO = {
  lut: ['Look as a LUT', 'Saves the colour of this look as a .cube file for Resolve, Premiere, Final Cut or LumaFusion. Pick the footage it will be used on, so log clips are decoded first. Grain, halation, softness and other effects that depend on the picture itself cannot go in a LUT; add them in your editor.'],
  // Sections
  era: ['Camera era', 'Picks a film stock and finishing typical of the time: lens softness, vignette, print or scan border, date stamp, fading and colour cast. Changing the era suggests a new look for this photo.'],
  suggest: ['Suggest a look', 'Reads this photo (brightness, contrast, colour of the light, saturation, point lights) and picks a stock and settings for the chosen era. Undo takes it back.'],
  stocks: ['Film stocks', 'Each stock models how a film renders colour, contrast, grain and glow. Names describe looks in the spirit of those films; they are approximations, not measured profiles.'],
  recipes: ['Your recipes', 'Your Fuji Recipes, applied as a look: film simulation, grain, white balance shift, highlights, shadows, colour, sharpness and clarity.'],
  presets: ['Saved looks', 'Store the current look (everything except crop, straightening and exposure) under a name, to use on other photos.'],
  detail: ['Detail', 'Sharpness, clarity and lens softness: how crisp fine detail looks.'],
  bwfilter: ['Contrast filter', 'Black-and-white photographers used coloured filters on the lens. Red darkens blue skies dramatically, yellow and orange less so, green lightens foliage.'],
  leak: ['Light leak', 'Light getting into the camera through a worn seal or when the back is opened, fogging the film from one edge.'],
  crop: ['Crop and straighten', 'Choose a frame shape and drag the box. Straightening rotates the photo and shrinks the crop so no empty corners show.'],
  frame: ['Frame', 'What is around the picture: a scanner\'s filed carrier, a white print border, or the 35mm film strip with sprocket holes and edge markings.'],
  shuffle: ['Shuffle', 'Every photo gets its own dust, carrier edge and stamp placement. Shuffle gives this photo a new random version.'],
  datestamp: ['Date stamp', 'The orange date that compact cameras of the 80s and 90s exposed onto the film with small LEDs. Strong over dark areas, faint over bright ones.'],
  stampStyle: ['Stamp style', 'How the date back drew its digits. LED: segmented orange digits, the classic 80s-90s look. Slim LCD: thinner, upright segments of later cameras. Dot matrix: digits made of dots. Typewriter: a printed-looking imprint.'],
  fx: ['Film effects', 'Optional effects, all off until you switch them on.'],
  aged: ['Aged negative', 'Film left for decades changes: the base yellows and the dyes fade at different speeds. Blacks turn warm and a little lifted, whites lose blue, and contrast and colour sink. The Holdovers team aged test film the same way to match it.'],
  falloff: ['Edge falloff', 'A projector lamp lights the centre of the frame more than the edges, and projection lenses are softer at the edges. The edges get a little darker, warmer and softer.'],
  fringe: ['Colour fringing', 'Film records colour in separate layers, and printing and scanning never line them up perfectly. Red and blue sit a fraction of a pixel apart, most visible on high-contrast edges.'],
  opticalSound: ['Optical sound', 'Release prints carried sound as an optical track: a narrower frequency range (roughly 100 Hz to 8 kHz), mono, with a faint hiss and the odd crackle.'],
  cadence24: ['24 fps and motion blur', 'Film runs at 24 frames per second with a shutter open for half of each frame (180 degrees). Higher frame rates are blended into 24 fps frames with matching motion blur. Applies on export.'],
  rollFlash: ['Roll flash', 'The first and last frames of a film roll are often fogged by light when the camera is loaded: an orange-white flash that burns in and out. Applies at the start and end of the clip.'],
  format: ['Film format', 'Sets the look of a gauge: frame shape, grain size, softness, vignette and, for Super 8, the rounded projector gate and stronger weave. 35mm is cleanest; Super 8 is grainiest and softest.'],
  titles: ['Titles', 'Text drawn onto the picture before the film look, so it gets grain, weave, halation and dirt like titles printed on film. Edit or remove them any time; the original clip is never changed.'],
  video: ['Video', 'Settings that only apply to video clips.'],
  profile: ['Picture profile', 'How the clip was recorded. Standard is normal video. F-Log and F-Log2 are Fujifilm\'s flat log profiles that keep more highlight and shadow detail; they are decoded to scene light before the film look, so they come out with full contrast and colour. Auto guesses from the picture.'],
  weave: ['Gate weave', 'In a film camera or projector each frame sits slightly differently in the gate, so the whole picture drifts a tiny amount from frame to frame. The picture is enlarged a little to hide the moving edges.'],
  flicker: ['Flicker', 'Small changes in brightness between frames, from the camera shutter, development and the projector lamp.'],
  dirt: ['Dirt, scratches and stains', 'Marks that change every frame, as on a projected print: dirt on the negative shows white, dirt on the print black, scratches run down the frame for a while, and now and then a chemical stain flashes.'],
  // Sliders
  exposure: ['Exposure', 'Overall brightness in stops (EV). +1 is twice the light. Negative film looks best slightly overexposed.'],
  temp: ['Warmth', 'White balance between cool (blue) and warm (orange).'],
  tint: ['Tint', 'White balance between green and magenta.'],
  contrast: ['Contrast', 'Steepness of the film\'s tone curve.'],
  highlights: ['Highlights', 'Like the camera setting: higher makes bright areas harder and brighter, lower softens them.'],
  shadows: ['Shadows', 'Like the camera setting: higher makes dark areas deeper and harder, lower opens them up.'],
  saturation: ['Saturation', 'Strength of colour, on top of the stock\'s own.'],
  fade: ['Fade', 'Lifts the blacks and dims the whites, like an old or faded print.'],
  sharpen: ['Sharpness', 'Crisper edges. Film scans from a lab were often sharpened a little.'],
  clarity: ['Clarity', 'Local contrast in the midtones: more makes textures pop, less makes the picture softer and dreamier.'],
  soften: ['Lens softness', 'Consumer lenses and lab scans don\'t resolve the finest detail. This takes the digital crispness off whiskers, hair and text.'],
  grain: ['Grain amount', 'How visible the film grain is. Each stock starts at its own typical amount.'],
  grainSize: ['Grain size', 'Larger grain looks like faster film or a bigger enlargement from a small negative.'],
  grainColour: ['Colour grain', 'How much the grain varies in colour (dye clouds) rather than only in brightness.'],
  grainRough: ['Roughness', 'Smoother or more clumpy, gritty grain.'],
  shadowGrain: ['Shadow grain', 'Underexposed parts of a negative are thin and grainy with some colour blotching. This sets how strong that is.'],
  mud: ['Thin shadows', 'Below a certain darkness a negative records nothing more: those tones merge into flat, slightly lifted grey instead of showing detail. Higher means muddier blacks.'],
  halation: ['Halation', 'Light that passes through the film, reflects off its base and comes back through the red layer: a red-orange rim around bright lights against dark areas.'],
  bloom: ['Bloom', 'A faint, wide haze around bright areas from the lens and the scan.'],
  glowThreshold: ['Threshold', 'How bright something must be before halation and bloom start.'],
  leakPos: ['Position', 'Which edge the leak comes from, and where along it.'],
  leakSize: ['Size', 'How far the leak spreads into the picture.'],
  angle: ['Straighten', 'Rotates the photo to level the horizon.'],
  vignette: ['Vignette', 'Darker corners, as from simple lenses. Negative values lighten the corners.'],
  dust: ['Dust', 'Dust and fibres on the negative when it was scanned: specks, flecks and the odd hair. Light on negatives, dark on slides.'],
  // Export
  exSize: ['Size', 'Long edge of the exported JPEG. Full resolution uses every pixel of the original.'],
  exDev: ['RAW development', 'Best runs the slow, high-quality demosaic for RAW files. Fast is about three times quicker for Fujifilm RAF files, with slightly softer fine detail.'],
  exQuality: ['JPEG quality', 'Higher keeps more detail and grain but makes a bigger file. 90 to 95 is a good range.'],
};

let pop = null;
let current = null;

function ensurePop() {
  if (pop) return pop;
  pop = document.createElement('div');
  pop.className = 'info-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'tooltip');
  document.body.appendChild(pop);
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !e.target.closest('.info') && !e.target.closest('.info-pop')) hide();
  });
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  return pop;
}

function hide() { if (pop) pop.hidden = true; current = null; }

function show(btn) {
  const entry = INFO[btn.dataset.info];
  if (!entry) return;
  const p = ensurePop();
  p.innerHTML = `<strong></strong><p></p>`;
  p.querySelector('strong').textContent = entry[0];
  p.querySelector('p').textContent = entry[1];
  p.hidden = false;
  current = btn;
  const r = btn.getBoundingClientRect();
  const w = Math.min(300, window.innerWidth - 16);
  p.style.width = `${w}px`;
  let left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  let top = r.bottom + 8;
  p.style.left = `${left}px`;
  p.style.top = `${top}px`;
  const ph = p.getBoundingClientRect().height;
  if (top + ph > window.innerHeight - 8) p.style.top = `${Math.max(8, r.top - ph - 8)}px`;
}

// An ⓘ button for a key. Tap or click toggles; on a mouse, hovering shows it too.
export function infoButton(key) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'info';
  b.dataset.info = key;
  b.setAttribute('aria-label', `About ${INFO[key]?.[0] || key}`);
  b.textContent = 'i';
  b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (current === b) hide(); else show(b);
  });
  b.addEventListener('dblclick', (e) => e.stopPropagation());
  if (window.matchMedia('(hover: hover)').matches) {
    b.addEventListener('mouseenter', () => show(b));
    b.addEventListener('mouseleave', () => { if (current === b) hide(); });
  }
  return b;
}

// Adds ⓘ buttons to every element with a data-info attribute.
export function attachInfo(root = document) {
  for (const el of root.querySelectorAll('[data-info]:not(.info)')) {
    if (el.querySelector(':scope > .info')) continue;
    el.appendChild(infoButton(el.dataset.info));
  }
}
