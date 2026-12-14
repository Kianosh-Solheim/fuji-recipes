import 'dart:typed_data';

import '../models/recipe.dart';
import 'ptp.dart';

/// Property codes of the X100VI custom-setting block (C1–C7), readable and
/// writable in CONNECTION MODE = USB RAW CONV./BACKUP RESTORE.
///
/// Sources: github.com/volodymyrsmirnov/x100vi-skill (docs/protocol.md) and
/// github.com/maam00/fujikit (docs/FUJIFILM-PROTOCOL.md), both MIT, both
/// measured on a real X100VI.
class FujiProp {
  static const usbMode = 0xD16E; // 6 = USB RAW CONV./BACKUP RESTORE
  static const slotSelect = 0xD18C; // 1–7
  static const slotName = 0xD18D; // PTP string
  static const imageSize = 0xD18E;
  static const imageQuality = 0xD18F;
  static const dynamicRange = 0xD190;
  static const dRangePriority = 0xD191;
  static const filmSimulation = 0xD192;
  static const monoWarmCool = 0xD193;
  static const monoMagentaGreen = 0xD194;
  static const grain = 0xD195;
  static const colourChrome = 0xD196;
  static const colourChromeBlue = 0xD197;
  static const smoothSkin = 0xD198;
  static const whiteBalance = 0xD199;
  static const wbShiftRed = 0xD19A;
  static const wbShiftBlue = 0xD19B;
  static const kelvin = 0xD19C;
  static const highlights = 0xD19D;
  static const shadows = 0xD19E;
  static const colour = 0xD19F;
  static const sharpness = 0xD1A0;
  static const noiseReduction = 0xD1A1;
  static const clarity = 0xD1A2;
  static const lensModOptimizer = 0xD1A3;
  static const colourSpace = 0xD1A4;

  /// Every 16-bit property of one slot, in register order.
  static const slotValues = [
    imageSize,
    imageQuality,
    dynamicRange,
    dRangePriority,
    filmSimulation,
    monoWarmCool,
    monoMagentaGreen,
    grain,
    colourChrome,
    colourChromeBlue,
    smoothSkin,
    whiteBalance,
    wbShiftRed,
    wbShiftBlue,
    kelvin,
    highlights,
    shadows,
    colour,
    sharpness,
    noiseReduction,
    clarity,
    lensModOptimizer,
    colourSpace,
  ];
}

const kUsbModeRawConvBackup = 6;
const kWbKelvin = 0x8007;
const kDrAuto = 0xFFFF;

/// Monochrome and sepia simulations refuse colour, Colour Chrome and WB shift.
const kMonoSims = {6, 7, 8, 9, 10, 12, 13, 14, 15};

const kFilmSimCodes = <String, int>{
  'provia': 1,
  'standard': 1,
  'proviastandard': 1,
  'velvia': 2,
  'vivid': 2,
  'velviavivid': 2,
  'astia': 3,
  'soft': 3,
  'astiasoft': 3,
  'proneghi': 4,
  'pronegativehi': 4,
  'pronegstd': 5,
  'pronegstandard': 5,
  'pronegativestd': 5,
  'pronegativestandard': 5,
  'monochrome': 6,
  'monochromeye': 7,
  'monochromey': 7,
  'monochromer': 8,
  'monochromeg': 9,
  'sepia': 10,
  'classicchrome': 11,
  'acros': 12,
  'acrosye': 13,
  'acrosy': 13,
  'acrosr': 14,
  'acrosg': 15,
  'eterna': 16,
  'eternacinema': 16,
  'classicneg': 17,
  'classicnegative': 17,
  'eternableachbypass': 18,
  'bleachbypass': 18,
  'nostalgicneg': 19,
  'nostalgicnegative': 19,
  'realaace': 20,
};

const kNoiseReductionCodes = <int, int>{
  -4: 0x8000,
  -3: 0x7000,
  -2: 0x4000,
  -1: 0x3000,
  0: 0x2000,
  1: 0x1000,
  2: 0x0000,
  3: 0x6000,
  4: 0x5000,
};

/// Grain as stored: written 1 (off, keeps the size), 2 weak small,
/// 3 strong small, 4 weak large, 5 strong large; read back 6 / 7 for off small / large.
const kGrainOffSmall = 6;
const kGrainOffLarge = 7;

const kWhiteBalanceCodes = <String, int>{
  'auto': 0x0002,
  'awb': 0x0002,
  'autowhitepriority': 0x8020,
  'whitepriority': 0x8020,
  'autoambiencepriority': 0x8021,
  'ambiencepriority': 0x8021,
  'daylight': 0x0004,
  'fine': 0x0004,
  'sunny': 0x0004,
  'incandescent': 0x0006,
  'tungsten': 0x0006,
  'underwater': 0x0008,
  'fluorescent1': 0x8001,
  'fluorescentlight1': 0x8001,
  'fluorescent2': 0x8002,
  'fluorescentlight2': 0x8002,
  'fluorescent3': 0x8003,
  'fluorescentlight3': 0x8003,
  'shade': 0x8006,
  'custom1': 0x8008,
  'custom2': 0x8009,
  'custom3': 0x800A,
};

String _norm(String s) =>
    s.toLowerCase().replaceAll(RegExp(r'filter|[^a-z0-9]'), '');

/// The camera-ready form of a recipe: raw 16-bit values per property.
class SlotLook {
  final String name;
  final Map<int, int> values;
  SlotLook(this.name, this.values);
}

/// Result of turning a recipe into a slot look.
class RecipeEncoding {
  final SlotLook? look;

  /// Settings that can't be encoded. Sending is refused while any exist.
  final List<String> errors;

  /// Recipe settings the camera can't store in a custom slot.
  final List<String> notSent;

  /// Look settings missing from the recipe, written as the camera default.
  final List<String> defaulted;

  RecipeEncoding(this.look, this.errors, this.notSent, this.defaulted);
  bool get ok => errors.isEmpty && look != null;
}

/// Turns a recipe into the slot values the X100VI stores.
RecipeEncoding encodeRecipe(Recipe r) {
  final errors = <String>[];
  final notSent = <String>[];
  final defaulted = <String>[];
  final v = <int, int>{};
  String? s(String key) {
    final x = r.settings[key]?.trim();
    return (x == null || x.isEmpty) ? null : x;
  }

  num? number(String key, String label) {
    final x = s(key);
    if (x == null) return null;
    final n =
        num.tryParse(x.replaceAll(',', '.').replaceFirst(RegExp(r'^\+'), ''));
    if (n == null) errors.add('$label: "$x" is not a number');
    return n;
  }

  void scaled(String key, String label, int prop, num lo, num hi, num step,
      {int scale = 10}) {
    final n = number(key, label);
    if (n == null) {
      if (s(key) == null) defaulted.add('$label 0');
      v[prop] = 0;
      return;
    }
    final steps = n / step;
    if (n < lo || n > hi || (steps - steps.round()).abs() > 1e-9) {
      final stepText = step == 1 ? 'whole numbers' : 'steps of $step';
      errors.add('$label: $n is outside $lo to $hi in $stepText');
      return;
    }
    v[prop] = (n * scale).round() & 0xFFFF;
  }

  // Film simulation.
  final sim = s('film_simulation');
  final simCode = sim == null ? null : kFilmSimCodes[_norm(sim)];
  if (sim == null) {
    errors.add('Film simulation is missing');
  } else if (simCode == null) {
    errors.add('Film simulation: "$sim" is not known');
  } else {
    v[FujiProp.filmSimulation] = simCode;
  }
  final mono = simCode != null && kMonoSims.contains(simCode);

  // Dynamic range. D-Range Priority is always written Off, since recipes set DR.
  final dr = s('dynamic_range');
  if (dr == null) {
    defaulted.add('Dynamic range DR100');
    v[FujiProp.dynamicRange] = 100;
  } else if (_norm(dr).contains('auto')) {
    v[FujiProp.dynamicRange] = kDrAuto;
  } else {
    final n = int.tryParse(_norm(dr).replaceAll(RegExp(r'[^0-9]'), ''));
    if (n == 100 || n == 200 || n == 400) {
      v[FujiProp.dynamicRange] = n!;
    } else {
      errors.add('Dynamic range: "$dr" should be DR100, DR200, DR400 or Auto');
    }
  }
  v[FujiProp.dRangePriority] = 0;

  // Grain.
  final ge = _norm(s('grain_effect') ?? 'off');
  final gs = _norm(s('grain_size') ?? 'small');
  if (s('grain_effect') == null) defaulted.add('Grain effect Off');
  final large = gs == 'large';
  if (gs != 'large' && gs != 'small') {
    errors.add('Grain size: "${s('grain_size')}" should be Small or Large');
  } else if (ge == 'off') {
    v[FujiProp.grain] = large ? kGrainOffLarge : kGrainOffSmall;
  } else if (ge == 'weak') {
    v[FujiProp.grain] = large ? 4 : 2;
  } else if (ge == 'strong') {
    v[FujiProp.grain] = large ? 5 : 3;
  } else {
    errors.add(
        'Grain effect: "${s('grain_effect')}" should be Off, Weak or Strong');
  }

  int? offWeakStrong(String key, String label) {
    final x = s(key);
    if (x == null) {
      if (!mono) defaulted.add('$label Off');
      return 1;
    }
    final c = {'off': 1, 'weak': 2, 'strong': 3}[_norm(x)];
    if (c == null) errors.add('$label: "$x" should be Off, Weak or Strong');
    return c;
  }

  final cce = offWeakStrong('colour_chrome_effect', 'Colour Chrome Effect');
  final ccb = offWeakStrong('colour_chrome_fx_blue', 'Colour Chrome FX Blue');
  if (cce != null) v[FujiProp.colourChrome] = cce;
  if (ccb != null) v[FujiProp.colourChromeBlue] = ccb;
  v[FujiProp.smoothSkin] = 1;

  // White balance.
  final wb = s('white_balance');
  if (wb == null) {
    defaulted.add('White balance Auto');
    v[FujiProp.whiteBalance] = 0x0002;
  } else {
    final k =
        RegExp(r'^(\d{4,5})\s*k?$', caseSensitive: false).firstMatch(wb.trim());
    final code = kWhiteBalanceCodes[_norm(wb)];
    if (k != null) {
      final kelvin = int.parse(k.group(1)!);
      if (kelvin < 2500 || kelvin > 10000) {
        errors.add('White balance: $kelvin K is outside 2500 to 10000 K');
      } else {
        v[FujiProp.whiteBalance] = kWbKelvin;
        v[FujiProp.kelvin] = (kelvin / 10).round() * 10;
      }
    } else if (code != null) {
      v[FujiProp.whiteBalance] = code;
    } else {
      errors.add(
          'White balance: "$wb" is not known (try Auto, Daylight, Shade or e.g. 5500K)');
    }
  }
  scaled('wb_shift_red', 'WB shift red', FujiProp.wbShiftRed, -9, 9, 1,
      scale: 1);
  scaled('wb_shift_blue', 'WB shift blue', FujiProp.wbShiftBlue, -9, 9, 1,
      scale: 1);

  scaled('highlights', 'Highlights', FujiProp.highlights, -2, 4, 0.5);
  scaled('shadows', 'Shadows', FujiProp.shadows, -2, 4, 0.5);
  if (mono) {
    if (s('colour') != null)
      notSent.add('Colour (${s('colour')}): ignored by monochrome simulations');
  } else {
    scaled('colour', 'Colour', FujiProp.colour, -4, 4, 1);
  }
  scaled('sharpness', 'Sharpness', FujiProp.sharpness, -4, 4, 1);
  scaled('clarity', 'Clarity', FujiProp.clarity, -5, 5, 1);

  final nr = number('noise_reduction', 'Noise reduction');
  if (nr == null) {
    if (s('noise_reduction') == null) {
      defaulted.add('Noise reduction 0');
      v[FujiProp.noiseReduction] = kNoiseReductionCodes[0]!;
    }
  } else if (nr != nr.round() ||
      !kNoiseReductionCodes.containsKey(nr.round())) {
    errors.add('Noise reduction: $nr should be a whole number from -4 to 4');
  } else {
    v[FujiProp.noiseReduction] = kNoiseReductionCodes[nr.round()]!;
  }

  if (mono) {
    // The camera refuses these for monochrome; leave whatever the slot holds.
    for (final p in [
      FujiProp.colourChrome,
      FujiProp.colourChromeBlue,
      FujiProp.wbShiftRed,
      FujiProp.wbShiftBlue
    ]) {
      v.remove(p);
    }
  }

  final ev = s('exposure_compensation');
  if (ev != null) {
    notSent.add(
        'Exposure compensation ($ev): set it on the dial, custom slots don\'t store it');
  }

  if (errors.isNotEmpty)
    return RecipeEncoding(null, errors, notSent, defaulted);
  return RecipeEncoding(
      SlotLook(slotNameFor(r.name), v), errors, notSent, defaulted);
}

/// The camera shows up to 25 characters; keep to printable ASCII.
String slotNameFor(String name) {
  const map = {
    'æ': 'ae',
    'ø': 'o',
    'å': 'a',
    'Æ': 'AE',
    'Ø': 'O',
    'Å': 'A',
    'é': 'e',
    'è': 'e',
    'ü': 'u',
    'ö': 'o',
    'ä': 'a',
    'Ü': 'U',
    'Ö': 'O',
    'Ä': 'A'
  };
  final b = StringBuffer();
  for (final ch in name.split('')) {
    final m = map[ch] ?? ch;
    for (final c in m.codeUnits) {
      if (c >= 0x20 && c < 0x7F) b.writeCharCode(c);
    }
  }
  final out = b.toString().trim();
  return out.length > 25 ? out.substring(0, 25).trimRight() : out;
}

/// One property write, as sent.
class SlotWrite {
  final int prop;
  final Uint8List bytes;
  SlotWrite(this.prop, this.bytes);
  SlotWrite.u16(this.prop, int value) : bytes = encodeU16(value);
}

/// The order the camera accepts writes in, from the measured sequence:
/// name, film simulation, D-Range Priority Off, DR, grain, chrome, smooth skin,
/// WB, Kelvin, WB shift, tone, colour, sharpness, NR, clarity.
/// Missing values are skipped, so the slot keeps what it had.
List<SlotWrite> planSlotWrites(SlotLook look) {
  final v = look.values;
  final w = <SlotWrite>[
    SlotWrite(FujiProp.slotName, encodePtpString(look.name))
  ];
  void put(int prop) {
    final x = v[prop];
    if (x != null) w.add(SlotWrite.u16(prop, x));
  }

  final sim = v[FujiProp.filmSimulation];
  final mono = sim != null && kMonoSims.contains(sim);
  put(FujiProp.filmSimulation);
  w.add(SlotWrite.u16(FujiProp.dRangePriority, 0));
  put(FujiProp.dynamicRange);
  final g = v[FujiProp.grain];
  if (g != null) {
    if (g == 1 || g == kGrainOffSmall || g == kGrainOffLarge) {
      // Off keeps the previous size, so set the size with Weak first.
      w.add(SlotWrite.u16(FujiProp.grain, g == kGrainOffLarge ? 4 : 2));
      w.add(SlotWrite.u16(FujiProp.grain, 1));
    } else {
      put(FujiProp.grain);
    }
  }
  if (!mono) {
    put(FujiProp.colourChrome);
    put(FujiProp.colourChromeBlue);
  }
  put(FujiProp.smoothSkin);
  put(FujiProp.whiteBalance);
  if (v[FujiProp.whiteBalance] == kWbKelvin) put(FujiProp.kelvin);
  if (!mono) {
    put(FujiProp.wbShiftRed);
    put(FujiProp.wbShiftBlue);
  }
  put(FujiProp.highlights);
  put(FujiProp.shadows);
  if (!mono) put(FujiProp.colour);
  put(FujiProp.sharpness);
  put(FujiProp.noiseReduction);
  put(FujiProp.clarity);
  final drp = v[FujiProp.dRangePriority];
  if (drp != null && drp != 0) {
    // Only when restoring a slot that had D-Range Priority on: it must come
    // last, since it blocks DR, highlight and shadow writes.
    w.add(SlotWrite.u16(FujiProp.dRangePriority, drp));
  }
  return w;
}

/// Whether a value read back matches what was meant to be stored.
bool readBackMatches(int prop, int intended, int actual) {
  if (actual == intended) return true;
  const grainOff = {1, kGrainOffSmall, kGrainOffLarge};
  if (prop == FujiProp.grain && grainOff.contains(intended)) {
    return actual == 1 || intended == 1 && grainOff.contains(actual);
  }
  return false;
}

/// A slot as read from the camera.
class SlotSnapshot {
  final int slot;
  final String name;
  final Map<int, int> values;
  SlotSnapshot(this.slot, this.name, this.values);

  SlotLook get look => SlotLook(name, values);

  Map<String, Object> toJson() => {
        'slot': slot,
        'name': name,
        'values': {for (final e in values.entries) hex(e.key): e.value},
      };

  static SlotSnapshot fromJson(Map<String, dynamic> j) => SlotSnapshot(
        j['slot'] as int,
        j['name'] as String,
        {
          for (final e in (j['values'] as Map).entries)
            int.parse((e.key as String).substring(2), radix: 16):
                e.value as int,
        },
      );
}
