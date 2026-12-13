// Camera guide data: the controls, the menus and the lessons.
// Positions of controls are approximate; names and menu items follow the X100VI manual.

export const VIEWS = {
  back:  { pos: [3.5, 5, 26],   target: [0, 0.2, 0] },
  front: { pos: [-3.5, 5, -26], target: [0, 0, -1] },
  top:   { pos: [1, 25, 7],     target: [0, 1, 0] },
  left:  { pos: [-24, 6, -8],   target: [-2, 0, -0.5] },
  right: { pos: [24, 6, 5],     target: [2, 0, 0] },
  topBack: { pos: [7, 16, 19],  target: [1.5, 1.5, 0] },
  bottom: { pos: [0, -23, 7],   target: [0, -1, 0] },
};

// Every control: name, where it is, what it does, which view shows it, and what you can do with it.
export const CONTROLS = {
  shutter: {
    name: 'Shutter button', where: 'Top, front right', view: 'topBack',
    what: 'Press halfway to focus and meter. Press all the way to take the photo.',
    actions: [['half', 'Half-press'], ['full', 'Press fully']],
  },
  power: {
    name: 'ON/OFF switch', where: 'Top, the collar around the shutter button', view: 'topBack',
    what: 'Turns the camera on and off.',
    actions: [['toggle', 'Switch']],
  },
  ssdial: {
    name: 'Shutter speed dial', where: 'Top, the big dial', view: 'top',
    what: 'Sets the shutter speed. A lets the camera choose. T lets the command dials set any speed.',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right']],
  },
  isodial: {
    name: 'ISO dial', where: 'Built into the shutter speed dial: lift its outer ring and turn', view: 'top',
    what: 'Sets ISO, shown in the small window on the dial. A means auto ISO.',
    actions: [['ccw', 'Lift and turn left'], ['cw', 'Lift and turn right']],
  },
  ecdial: {
    name: 'Exposure compensation dial', where: 'Top, back right corner', view: 'topBack',
    what: 'Makes photos brighter (+) or darker (−). C lets the front command dial set it.',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right']],
  },
  fn1: {
    name: 'Fn1 button', where: 'Top, next to the shutter button', view: 'topBack',
    what: 'A button you can give your own function (hold DISP/BACK to assign it).',
    actions: [['press', 'Press']],
  },
  hotshoe: {
    name: 'Hot shoe', where: 'Top, middle', view: 'top',
    what: 'Mount for an external flash or accessory.',
    actions: [],
  },
  frontdial: {
    name: 'Front command dial', where: 'Front, top right (seen from behind), under your index finger', view: 'front',
    what: 'Changes settings. In menus it switches pages.',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right'], ['press', 'Press']],
  },
  lever: {
    name: 'Viewfinder selector', where: 'Front, beside the lens, under your middle finger', view: 'front',
    what: 'Pull it away from the lens to switch between the electronic and optical viewfinder. In the optical viewfinder, push it toward the lens for the electronic rangefinder: a small zoomed view in the corner. Pull and hold 2 seconds for the ND filter.',
    actions: [['right', 'Pull away from lens'], ['left', 'Push toward lens']],
  },
  fn2: {
    name: 'Fn2 button', where: 'Front, in the middle of the viewfinder selector', view: 'front',
    what: 'A button you can give your own function.',
    actions: [['press', 'Press']],
  },
  vfwindow: {
    name: 'Viewfinder window', where: 'Front, top left (seen from the front)', view: 'front',
    what: 'The optical viewfinder looks out through this window. Keep fingers off it.',
    actions: [],
  },
  aflamp: {
    name: 'AF-assist lamp / self-timer lamp', where: 'Front, above the lens', view: 'front',
    what: 'Lights up to help focus in the dark, and blinks during the self-timer.',
    actions: [],
  },
  flash: {
    name: 'Built-in flash', where: 'Front, top', view: 'front',
    what: 'A small flash. Set it up in the FLASH SETTING menu.',
    actions: [],
  },
  aperture: {
    name: 'Aperture ring', where: 'Lens, the ring with the two tabs, nearer the front', view: 'front',
    what: 'Sets the aperture, f/2 to f/16. Lower numbers blur the background more. A lets the camera choose.',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right']],
  },
  controlring: {
    name: 'Control ring / focus ring', where: 'Lens, the ring nearest the body', view: 'front',
    what: 'In manual focus (M) it focuses. In S or C it does what you set it to: by default nothing extra (STANDARD).',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right']],
  },
  frontring: {
    name: 'Front ring', where: 'The very front of the lens', view: 'front',
    what: 'Unscrews to fit the adapter ring for filters and weather sealing.',
    actions: [],
  },
  focusmode: {
    name: 'Focus mode selector', where: 'Left side of the body (seen from behind), near the lens', view: 'left',
    what: 'S: focuses once when you half-press and locks. C: keeps focusing on moving subjects. M: manual focus with the control ring.',
    actions: [['S', 'Slide to S'], ['C', 'Slide to C'], ['M', 'Slide to M']],
  },
  eyepiece: {
    name: 'Viewfinder eyepiece', where: 'Back, top left', view: 'back',
    what: 'Look through here. The eye sensor switches from the screen to the viewfinder when your eye is close.',
    actions: [['look', 'Look through it']],
  },
  eyesensor: {
    name: 'Eye sensor', where: 'Back, right of the eyepiece', view: 'back',
    what: 'Switches to the viewfinder when your eye comes close.',
    actions: [],
  },
  diopter: {
    name: 'Diopter control', where: 'Back, beside the eyepiece', view: 'back',
    what: 'Adjusts the viewfinder to your eyesight. Turn it until the viewfinder text looks sharp.',
    actions: [],
  },
  drive: {
    name: 'DRIVE/DELETE button', where: 'Back, top row', view: 'back',
    what: 'While shooting: drive modes (single shot, burst, bracketing). In playback: deletes the photo.',
    actions: [['press', 'Press']],
  },
  ael: {
    name: 'AEL/AFL button', where: 'Back, top right, left of the rear dial', view: 'back',
    what: 'Locks exposure and/or focus while you hold it, so you can reframe.',
    actions: [['press', 'Press']],
  },
  reardial: {
    name: 'Rear command dial', where: 'Back, top right corner, under your thumb', view: 'back',
    what: 'Turn it to change settings and move through menus. Press it like a button to zoom in on the focus point (focus check), or to zoom in playback.',
    actions: [['ccw', 'Turn left'], ['cw', 'Turn right'], ['press', 'Press in']],
  },
  lamp: {
    name: 'Indicator lamp', where: 'Back, right edge', view: 'back',
    what: 'Shows focus and recording status, and blinks while a photo is saved.',
    actions: [],
  },
  q: {
    name: 'Q button', where: 'Back, on the thumb rest', view: 'back',
    what: 'Opens the quick menu: your most used settings on one screen.',
    actions: [['press', 'Press']],
  },
  play: {
    name: 'PLAY button', where: 'Back, right of the screen', view: 'back',
    what: 'Shows the photos you have taken.',
    actions: [['press', 'Press']],
  },
  stick: {
    name: 'Focus lever (focus stick)', where: 'Back, right of the screen, under your thumb', view: 'back',
    what: 'Tilt it to move the focus point, press it in to show the focus point or put it back in the middle. In menus it moves up, down, left and right.',
    actions: [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['press', 'Press in']],
  },
  menuok: {
    name: 'MENU/OK button', where: 'Back, right of the screen, below the focus lever', view: 'back',
    what: 'Opens the menu, and confirms a choice.',
    actions: [['press', 'Press']],
  },
  dispback: {
    name: 'DISP/BACK button', where: 'Back, bottom right', view: 'back',
    what: 'Goes back one step in menus. While shooting it changes what the screen shows. Hold it to assign the Fn buttons.',
    actions: [['press', 'Press']],
  },
  lcd: {
    name: 'Screen (touch, tilting)', where: 'Back', view: 'back',
    what: 'Shows the live view, menus and photos. It tilts up and down.',
    actions: [],
  },
  battery: {
    name: 'Battery and card door', where: 'Bottom', view: 'bottom',
    what: 'Holds the NP-W126S battery and the SD card.',
    actions: [],
  },
  tripod: {
    name: 'Tripod mount', where: 'Bottom', view: 'bottom',
    what: 'Screw thread for a tripod or plate.',
    actions: [],
  },
  ports: {
    name: 'Connector cover', where: 'Right side (seen from behind)', view: 'right',
    what: 'Behind it: USB-C (charging, webcam), micro HDMI and the microphone/remote socket.',
    actions: [],
  },
};

// ------------------------------------------------------------------ menus

export const FILM_SIMS = ['PROVIA/STANDARD', 'Velvia/VIVID', 'ASTIA/SOFT', 'CLASSIC CHROME', 'REALA ACE',
  'PRO Neg. Hi', 'PRO Neg. Std', 'CLASSIC Neg.', 'NOSTALGIC Neg.', 'ETERNA/CINEMA', 'ETERNA BLEACH BYPASS',
  'ACROS', 'MONOCHROME', 'SEPIA'];

const onOff = ['ON', 'OFF'];
const steps = (a, b) => { const r = []; for (let i = b; i >= a; i--) r.push((i > 0 ? '+' : '') + i); return r; };

// key: links the item to the simulator's settings. act: opens a screen instead of options.
export const MENU = [
  { id: 'iq', short: 'IQ', name: 'IMAGE QUALITY SETTING', items: [
    { name: 'SELECT CUSTOM SETTING', opts: ['NONE', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'], key: 'custom' },
    { name: 'EDIT/SAVE CUSTOM SETTING' },
    { name: 'IMAGE SIZE', opts: ['L 3:2', 'M 3:2', 'S 3:2', 'L 16:9', 'L 1:1'], key: 'size' },
    { name: 'IMAGE QUALITY', opts: ['FINE', 'NORMAL', 'FINE+RAW', 'NORMAL+RAW', 'RAW'], key: 'quality' },
    { name: 'FILM SIMULATION', opts: FILM_SIMS, key: 'filmSim' },
    { name: 'GRAIN EFFECT', opts: ['OFF', 'WEAK SMALL', 'WEAK LARGE', 'STRONG SMALL', 'STRONG LARGE'], key: 'grain' },
    { name: 'COLOR CHROME EFFECT', opts: ['OFF', 'WEAK', 'STRONG'], key: 'cce' },
    { name: 'COLOR CHROME FX BLUE', opts: ['OFF', 'WEAK', 'STRONG'], key: 'ccb' },
    { name: 'SMOOTH SKIN EFFECT', opts: ['OFF', 'WEAK', 'STRONG'], key: 'skin' },
    { name: 'WHITE BALANCE', opts: ['AUTO', 'AUTO WHITE PRIORITY', 'AUTO AMBIENCE PRIORITY', 'DAYLIGHT', 'SHADE', 'FLUORESCENT 1', 'INCANDESCENT', 'KELVIN'], key: 'wb' },
    { name: 'DYNAMIC RANGE', opts: ['AUTO', 'DR100', 'DR200', 'DR400'], key: 'dr' },
    { name: 'HIGHLIGHT', opts: steps(-2, 4), key: 'hl' },
    { name: 'SHADOW', opts: steps(-2, 4), key: 'sh' },
    { name: 'COLOR', opts: steps(-4, 4), key: 'color' },
    { name: 'SHARPNESS', opts: steps(-4, 4), key: 'sharp' },
    { name: 'HIGH ISO NR', opts: steps(-4, 4), key: 'nr' },
    { name: 'CLARITY', opts: steps(-5, 5), key: 'clarity' },
    { name: 'LONG EXPOSURE NR', opts: onOff, key: 'lenr' },
  ]},
  { id: 'af', short: 'AF', name: 'AF/MF SETTING', items: [
    { name: 'FOCUS AREA', act: 'focusSelect', info: 'Opens the focus point display: tilt the lever to move it, turn the rear dial to resize it.' },
    { name: 'AF MODE', opts: ['SINGLE POINT', 'ZONE', 'WIDE/TRACKING', 'ALL'], key: 'afMode',
      info: 'SINGLE POINT focuses on one spot you choose: best for an eye. ZONE uses a group of points. WIDE/TRACKING lets the camera pick, and follows the subject in C.' },
    { name: 'AF-C CUSTOM SETTINGS', opts: ['SET 1 MULTI PURPOSE', 'SET 2 IGNORE OBSTACLES', 'SET 3 ACCELERATING', 'SET 4 SUDDENLY APPEARING', 'SET 5 ERRATIC'], key: 'afc' },
    { name: 'STORE AF MODE BY ORIENTATION', opts: ['OFF', 'FOCUS AREA ONLY', 'ON'], key: 'orient' },
    { name: 'AF POINT DISPLAY', opts: onOff, key: 'afPointDisplay' },
    { name: 'NUMBER OF FOCUS POINTS', opts: ['117 POINTS', '425 POINTS'], key: 'points' },
    { name: 'PRE-AF', opts: onOff, key: 'preAF', info: 'ON keeps focusing even before you half-press. Uses more battery.' },
    { name: 'AF ILLUMINATOR', opts: onOff, key: 'afIllum' },
    { name: 'FACE/EYE DETECTION SETTING', key: 'faceEye',
      opts: ['FACE ON/EYE AUTO', 'FACE ON/RIGHT EYE PRIORITY', 'FACE ON/LEFT EYE PRIORITY', 'FACE ON/EYE OFF', 'FACE OFF/EYE OFF'],
      info: 'Lets the camera find faces and eyes and focus on them for you.' },
    { name: 'SUBJECT DETECTION SETTING', opts: ['OFF', 'ANIMAL', 'BIRD', 'AUTOMOBILE', 'MOTORCYCLE & BIKE', 'AIRPLANE', 'TRAIN'], key: 'subject' },
    { name: 'AF+MF', opts: onOff, key: 'afmf', info: 'ON lets you fine-tune focus with the control ring after the camera has focused (hold the shutter halfway).' },
    { name: 'MF ASSIST', opts: ['STANDARD', 'DIGITAL SPLIT IMAGE', 'DIGITAL MICROPRISM', 'FOCUS PEAK HIGHLIGHT'], key: 'mfAssist',
      info: 'Helps you see focus in manual focus. FOCUS PEAK HIGHLIGHT outlines sharp edges in colour.' },
    { name: 'FOCUS CHECK', opts: onOff, key: 'focusCheck', info: 'ON zooms in automatically when you turn the focus ring in manual focus.' },
    { name: 'INTERLOCK SPOT AE & FOCUS AREA', opts: onOff, key: 'spotAE' },
    { name: 'INSTANT AF SETTING', opts: ['AF-S', 'AF-C'], key: 'instantAF' },
    { name: 'DEPTH-OF-FIELD SCALE', opts: ['FILM FORMAT BASIS', 'PIXEL BASIS'], key: 'dof' },
    { name: 'RELEASE/FOCUS PRIORITY', opts: ['AF-S: FOCUS', 'AF-S: RELEASE'], key: 'prio' },
    { name: 'AF RANGE LIMITER', opts: ['OFF', 'PRESET 1', 'PRESET 2', 'CUSTOM'], key: 'limiter' },
    { name: 'TOUCH SCREEN MODE', opts: ['SHOT', 'AF', 'AREA', 'OFF'], key: 'touch' },
    { name: 'CORRECTED AF FRAME', opts: onOff, key: 'corrected' },
  ]},
  { id: 'shoot', short: 'SH', name: 'SHOOTING SETTING', items: [
    { name: 'DRIVE SETTING' },
    { name: 'SELF-TIMER', opts: ['OFF', '2 SEC', '10 SEC'], key: 'timer' },
    { name: 'INTERVAL TIMER SHOOTING' },
    { name: 'PHOTOMETRY', opts: ['MULTI', 'CENTER WEIGHTED', 'AVERAGE', 'SPOT'], key: 'meter' },
    { name: 'SHUTTER TYPE', opts: ['MECHANICAL', 'ELECTRONIC', 'MECHANICAL + ELECTRONIC'], key: 'shutterType' },
    { name: 'FLICKER REDUCTION', opts: onOff, key: 'flicker' },
    { name: 'ISO AUTO SETTING', opts: ['AUTO1', 'AUTO2', 'AUTO3'], key: 'isoAuto' },
    { name: 'ND FILTER', opts: onOff, key: 'nd' },
    { name: 'DIGITAL TELE-CONV.', opts: ['35mm', '50mm', '70mm'], key: 'tele' },
    { name: 'IS MODE', opts: ['CONTINUOUS', 'SHOOTING ONLY', 'OFF'], key: 'is' },
  ]},
  { id: 'flash', short: 'FL', name: 'FLASH SETTING', items: [
    { name: 'FLASH FUNCTION SETTING' },
    { name: 'RED EYE REMOVAL', opts: onOff, key: 'redeye' },
    { name: 'TTL-LOCK MODE' },
  ]},
  { id: 'movie', short: 'MV', name: 'MOVIE SETTING', items: [
    { name: 'MOVIE MODE' },
    { name: 'F-Log/HLG RECORDING' },
  ]},
  { id: 'setup', short: 'SU', name: 'SET UP', items: [
    { name: 'USER SETTING' },
    { name: 'SOUND SET-UP' },
    { name: 'SCREEN SET-UP' },
    { name: 'BUTTON/DIAL SETTING' },
    { name: 'POWER MANAGEMENT' },
    { name: 'SAVE DATA SET-UP' },
    { name: 'CONNECTION SETTING' },
  ]},
  { id: 'my', short: 'MY', name: 'MY MENU SETTING', items: [
    { name: 'ADD ITEMS' },
    { name: 'RANK ITEMS' },
    { name: 'REMOVE ITEMS' },
  ]},
];

// Example quick menu (yours can be rearranged: hold Q).
export const QMENU = ['custom', 'filmSim', 'grain', 'cce', 'wb', 'dr', 'hl', 'sh',
  'color', 'sharp', 'nr', 'clarity', 'afMode', 'faceEye', 'shutterType', 'is'];

export const DEFAULTS = {
  custom: 'NONE', size: 'L 3:2', quality: 'FINE', filmSim: 'PROVIA/STANDARD', grain: 'OFF', cce: 'OFF', ccb: 'OFF',
  skin: 'OFF', wb: 'AUTO', dr: 'AUTO', hl: '0', sh: '0', color: '0', sharp: '0', nr: '0', clarity: '0', lenr: 'ON',
  afMode: 'ZONE', afc: 'SET 1 MULTI PURPOSE', orient: 'OFF', afPointDisplay: 'OFF', points: '117 POINTS',
  preAF: 'OFF', afIllum: 'ON', faceEye: 'FACE OFF/EYE OFF', subject: 'OFF', afmf: 'OFF', mfAssist: 'STANDARD',
  focusCheck: 'OFF', spotAE: 'OFF', instantAF: 'AF-S', dof: 'PIXEL BASIS', prio: 'AF-S: FOCUS', limiter: 'OFF',
  touch: 'AF', corrected: 'OFF', timer: 'OFF', meter: 'MULTI', shutterType: 'MECHANICAL + ELECTRONIC',
  flicker: 'OFF', isoAuto: 'AUTO1', nd: 'OFF', tele: '35mm', is: 'SHOOTING ONLY', redeye: 'ON',
};

// ------------------------------------------------------------------ lessons
// Each step points at a control and says what to do. `done(s)` is checked after every action,
// so you can do it yourself; `show(s)` returns the next action for the "Show me" button.

const AF = 1; // index of AF/MF SETTING in MENU
const itemIndex = (tab, name) => MENU[tab].items.findIndex((i) => i.name === name);

// Next action to reach a menu item from wherever the simulator is.
export function navToItem(s, tab, name) {
  const target = itemIndex(tab, name);
  if (s.screen !== 'menu' && s.screen !== 'options') return ['menuok', 'press'];
  if (s.screen === 'options') return ['dispback', 'press'];
  if (s.menu.tab !== tab) {
    if (s.menu.col !== 'tabs') return ['stick', 'left'];
    return ['stick', s.menu.tab < tab ? 'down' : 'up'];
  }
  if (s.menu.col === 'tabs') return ['stick', 'right'];
  if (s.menu.item !== target) return ['stick', s.menu.item < target ? 'down' : 'up'];
  return ['menuok', 'press'];
}

export function navToOption(s, value) {
  const opts = s.options?.opts || [];
  const t = opts.indexOf(value);
  if (s.options.idx !== t) return ['stick', s.options.idx < t ? 'down' : 'up'];
  return ['menuok', 'press'];
}

const toLive = (s) => (s.screen === 'live' ? null : s.screen === 'play' ? ['play', 'press'] : ['dispback', 'press']);
const inFrame = (s, x, y) => Math.abs(s.fx - x) < s.frameW() / 2 - 0.012 && Math.abs(s.fy - y) < s.frameW() * 0.75 - 0.015;
const EYE = [0.585, 0.385]; // where the right-hand eye of the person sits in the scene (fraction of the frame)

export const LESSONS = [
  {
    id: 'big-focus-point', title: 'Make the focus point big and put it on an eye',
    steps: [
      { target: 'focusmode', text: 'Find the focus mode selector on the left side of the camera, near the lens. Slide it to S.',
        done: (s) => s.focusMode === 'S', show: () => ['focusmode', 'S'] },
      { target: 'menuok', text: 'Press MENU/OK to open the menu.',
        done: (s) => s.screen === 'menu', show: (s) => (s.screen === 'live' ? ['menuok', 'press'] : toLive(s)) },
      { target: 'stick', text: 'With the focus lever, go left to the tabs, down to AF/MF SETTING, then right into it. Move down to AF MODE and press MENU/OK.',
        done: (s) => s.screen === 'options' && s.options.key === 'afMode', show: (s) => navToItem(s, AF, 'AF MODE') },
      { target: 'stick', text: 'Choose SINGLE POINT and press MENU/OK.',
        done: (s) => s.values.afMode === 'SINGLE POINT', show: (s) => (s.screen === 'options' ? navToOption(s, 'SINGLE POINT') : navToItem(s, AF, 'AF MODE')) },
      { target: 'dispback', text: 'Press DISP/BACK until you are back at the live view.',
        done: (s) => s.screen === 'live', show: toLive },
      { target: 'stick', text: 'Press the focus lever straight in. The focus frame appears with arrows around it.',
        done: (s) => s.screen === 'focusSelect', show: () => ['stick', 'press'] },
      { target: 'reardial', text: 'Turn the rear command dial to the right to make the frame bigger. Six sizes; go to the biggest.',
        done: (s) => s.frameSize >= 5, show: () => ['reardial', 'cw'] },
      { target: 'stick', text: 'Tilt the focus lever to move the frame onto the eye on the right.',
        done: (s) => inFrame(s, ...EYE),
        show: (s) => {
          if (s.screen !== 'focusSelect') return ['stick', 'press'];
          if (Math.abs(s.fy - EYE[1]) > 0.03) return ['stick', s.fy > EYE[1] ? 'up' : 'down'];
          return ['stick', s.fx > EYE[0] ? 'left' : 'right'];
        } },
      { target: 'menuok', text: 'Press MENU/OK to keep the frame there.',
        done: (s) => s.screen === 'live', show: () => ['menuok', 'press'] },
      { target: 'shutter', text: 'Half-press the shutter button. The frame turns green and the eye is sharp.',
        done: (s) => s.focused && s.focusedOn === 'person', show: () => ['shutter', 'half'] },
      { target: 'reardial', text: 'Done. Next, try “Zoom in to check focus” to see the eye really big before you shoot.' },
    ],
  },
  {
    id: 'focus-zoom', title: 'Zoom in to check focus before the shot',
    steps: [
      { target: 'focusmode', text: 'Focus zoom works in S with SINGLE POINT, or in M. Slide the focus mode selector to S.',
        done: (s) => s.focusMode === 'S', show: () => ['focusmode', 'S'] },
      { target: 'menuok', text: 'Make sure AF MODE is SINGLE POINT: MENU/OK › AF/MF SETTING › AF MODE.',
        done: (s) => s.values.afMode === 'SINGLE POINT',
        show: (s) => (s.screen === 'options' && s.options.key === 'afMode' ? navToOption(s, 'SINGLE POINT') : navToItem(s, AF, 'AF MODE')) },
      { target: 'dispback', text: 'Go back to the live view with DISP/BACK.', done: (s) => s.screen === 'live', show: toLive },
      { target: 'reardial', text: 'Press the rear command dial in, like a button. The screen zooms in on the focus frame.',
        done: (s) => s.zoom, show: () => ['reardial', 'press'] },
      { target: 'shutter', text: 'Half-press the shutter while zoomed in. Now you can see if the eye is really sharp.',
        done: (s) => s.focused, show: () => ['shutter', 'half'] },
      { target: 'reardial', text: 'Press the rear command dial again to zoom back out.',
        done: (s) => !s.zoom, show: () => ['reardial', 'press'] },
      { target: 'menuok', text: 'Nothing happens when you press the dial? Check: switch on S or M, AF MODE on SINGLE POINT, and PRE-AF set to OFF.' },
    ],
  },
  {
    id: 'check-after', title: 'Check focus after taking the photo',
    steps: [
      { target: 'shutter', text: 'Take a photo: press the shutter button all the way.',
        done: (s) => s.shots.length > 0, show: (s) => (s.screen === 'live' ? ['shutter', 'full'] : toLive(s)) },
      { target: 'play', text: 'Press PLAY to see it.', done: (s) => s.screen === 'play', show: () => ['play', 'press'] },
      { target: 'reardial', text: 'Press the rear command dial in. It jumps straight to the spot where the camera focused, enlarged.',
        done: (s) => s.playZoom > 0, show: () => ['reardial', 'press'] },
      { target: 'reardial', text: 'Turn the rear dial to zoom more or less. Tilt the focus lever to look around.',
        done: (s) => s.playZoom > 1, show: () => ['reardial', 'cw'] },
      { target: 'shutter', text: 'Half-press the shutter to go straight back to shooting.',
        done: (s) => s.screen === 'live', show: () => ['shutter', 'half'] },
    ],
  },
  {
    id: 'erf', title: 'See the whole scene with a zoomed corner (electronic rangefinder)',
    view: 'finder',
    steps: [
      { target: 'eyepiece', text: 'This works in the viewfinder. The panel now shows what you see through the eyepiece.',
        done: (s) => s.panel === 'finder', show: () => ['eyepiece', 'look'] },
      { target: 'lever', text: 'Pull the viewfinder selector on the front away from the lens. The view switches to the optical viewfinder: real glass, the whole scene.',
        done: (s) => s.finder !== 'EVF', show: () => ['lever', 'right'] },
      { target: 'lever', text: 'Now push the same lever toward the lens. A small zoomed view of the focus area appears in the bottom right corner.',
        done: (s) => s.finder === 'ERF', show: () => ['lever', 'left'] },
      { target: 'shutter', text: 'Half-press the shutter: the corner view shows whether your subject is sharp.',
        done: (s) => s.focused, show: () => ['shutter', 'half'] },
      { target: 'reardial', text: 'Press the rear command dial in to change how much the corner view is zoomed.',
        done: (s) => s.erfMag > 0, show: () => ['reardial', 'press'] },
      { target: 'lever', text: 'Push toward the lens again to hide the corner view, or pull away from the lens to go back to the electronic viewfinder.' },
    ],
  },
  {
    id: 'eye-af', title: 'Let the camera find the eye (face/eye detection)',
    steps: [
      { target: 'focusmode', text: 'Slide the focus mode selector to S (or C for people who move).',
        done: (s) => s.focusMode !== 'M', show: () => ['focusmode', 'S'] },
      { target: 'menuok', text: 'Open MENU/OK › AF/MF SETTING › FACE/EYE DETECTION SETTING.',
        done: (s) => s.screen === 'options' && s.options.key === 'faceEye', show: (s) => navToItem(s, AF, 'FACE/EYE DETECTION SETTING') },
      { target: 'stick', text: 'Choose FACE ON/EYE AUTO and press MENU/OK. (RIGHT or LEFT EYE PRIORITY picks one eye every time.)',
        done: (s) => s.values.faceEye.startsWith('FACE ON') && s.screen !== 'options',
        show: (s) => (s.screen === 'options' ? navToOption(s, 'FACE ON/EYE AUTO') : navToItem(s, AF, 'FACE/EYE DETECTION SETTING')) },
      { target: 'dispback', text: 'Back to the live view. A box now follows the face.', done: (s) => s.screen === 'live', show: toLive },
      { target: 'shutter', text: 'Half-press the shutter. The green box goes on the eye.',
        done: (s) => s.focused, show: () => ['shutter', 'half'] },
    ],
  },
  {
    id: 'manual', title: 'Focus by hand with the focus ring',
    steps: [
      { target: 'focusmode', text: 'Slide the focus mode selector to M.', done: (s) => s.focusMode === 'M', show: () => ['focusmode', 'M'] },
      { target: 'menuok', text: 'Turn on FOCUS CHECK: MENU/OK › AF/MF SETTING › FOCUS CHECK › ON. Then the screen zooms in by itself when you focus.',
        done: (s) => s.values.focusCheck === 'ON' && s.screen !== 'options',
        show: (s) => (s.screen === 'options' && s.options.key === 'focusCheck' ? navToOption(s, 'ON') : navToItem(s, AF, 'FOCUS CHECK')) },
      { target: 'dispback', text: 'Back to the live view.', done: (s) => s.screen === 'live', show: toLive },
      { target: 'controlring', text: 'Turn the control ring (the ring nearest the body) until the eye looks sharp. The distance scale shows where you are focused.',
        done: (s) => s.focusedOn === 'person', show: (s) => ['controlring', s.mfDist > 2 ? 'ccw' : 'cw'] },
      { target: 'shutter', text: 'Half-press the shutter to leave the zoomed view, then shoot.', done: (s) => !s.zoom, show: () => ['shutter', 'half'] },
    ],
  },
  {
    id: 'q', title: 'Change settings quickly with the Q menu',
    steps: [
      { target: 'q', text: 'Press the Q button on the thumb rest.', done: (s) => s.screen === 'q', show: () => ['q', 'press'] },
      { target: 'stick', text: 'Tilt the focus lever to pick a tile, for example FILM SIMULATION.',
        done: (s) => s.screen === 'q' && s.qIdx === 1, show: (s) => ['stick', s.qIdx < 1 ? 'right' : 'left'] },
      { target: 'reardial', text: 'Turn the rear command dial to change it.', done: (s) => s.values.filmSim !== 'PROVIA/STANDARD', show: () => ['reardial', 'cw'] },
      { target: 'q', text: 'Press Q again (or MENU/OK) to close it.', done: (s) => s.screen === 'live', show: () => ['q', 'press'] },
      { target: 'q', text: 'Hold Q to rearrange the tiles on your own camera.' },
    ],
  },
  {
    id: 'tour', title: 'Tour: every button and dial',
    steps: ['shutter', 'power', 'ssdial', 'isodial', 'ecdial', 'fn1', 'frontdial', 'lever', 'aperture', 'controlring', 'focusmode',
      'eyepiece', 'diopter', 'drive', 'ael', 'reardial', 'q', 'play', 'stick', 'menuok', 'dispback', 'lcd', 'ports', 'battery']
      .map((id) => ({ target: id, text: `${CONTROLS[id].name}. ${CONTROLS[id].what}` })),
  },
];
