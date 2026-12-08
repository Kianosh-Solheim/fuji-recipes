import 'dart:convert';
import 'dart:io';

import 'fuji_slots.dart';
import 'ptp.dart';

/// A problem the person can fix, with a plain explanation.
class CameraException implements Exception {
  final String message;
  CameraException(this.message);
  @override
  String toString() => message;
}

/// Talks to a Fujifilm X100VI in USB RAW CONV./BACKUP RESTORE mode and
/// reads and writes its custom slots C1–C7.
class FujiCamera {
  final PtpSession session;
  final PtpDeviceInfo info;

  /// Pause after selecting a slot, and between writes, as the reference
  /// implementations do. Tests set these to zero.
  final Duration selectSettle;
  final Duration writeGap;

  FujiCamera._(this.session, this.info, this.selectSettle, this.writeGap);

  static const supportedModels = {'X100VI'};

  /// Opens a session and checks that this is a supported camera in the right mode.
  static Future<FujiCamera> open(
    PtpTransport transport, {
    Duration selectSettle = const Duration(milliseconds: 100),
    Duration writeGap = const Duration(milliseconds: 20),
  }) async {
    final session = PtpSession(transport);
    await session.open();
    try {
      final info = await session.deviceInfo();
      if (!supportedModels.contains(info.model.trim())) {
        throw CameraException(
            'Found a ${info.model.trim()}. Only the X100VI is supported for now, '
            'since its custom slots are the ones that have been mapped and tested.');
      }
      if (!info.properties.contains(FujiProp.slotSelect)) {
        throw CameraException(
            'The camera is not in the right USB mode. On the camera, open '
            'MENU > NETWORK/USB SETTING > CONNECTION MODE and choose '
            'USB RAW CONV./BACKUP RESTORE, then reconnect the cable.');
      }
      return FujiCamera._(session, info, selectSettle, writeGap);
    } catch (_) {
      await session.close();
      rethrow;
    }
  }

  Future<void> close() => session.close();

  Future<void> _select(int slot) async {
    if (slot < 1 || slot > 7) throw ArgumentError('Slot must be 1 to 7');
    await session.setProp(FujiProp.slotSelect, encodeU16(slot));
    await Future.delayed(selectSettle);
    final now = decodeU16(await session.getProp(FujiProp.slotSelect));
    if (now != slot) {
      throw CameraException(
          'The camera did not switch to C$slot (it reports C$now). Nothing was written.');
    }
  }

  Future<SlotSnapshot> readSlot(int slot) async {
    await _select(slot);
    final name = decodePtpString(await session.getProp(FujiProp.slotName));
    final values = <int, int>{};
    for (final p in FujiProp.slotValues) {
      values[p] = decodeU16(await session.getProp(p));
    }
    return SlotSnapshot(slot, name, values);
  }

  Future<List<SlotSnapshot>> readAllSlots() async =>
      [for (var n = 1; n <= 7; n++) await readSlot(n)];

  /// Writes [look] into slot [slot] and reads every written value back.
  Future<void> writeSlot(int slot, SlotLook look,
      {void Function(int done, int total)? onProgress}) async {
    final writes = planSlotWrites(look);
    await _select(slot);
    for (var i = 0; i < writes.length; i++) {
      final w = writes[i];
      try {
        await session.setProp(w.prop, w.bytes);
      } on PtpException catch (e) {
        throw CameraException(
            'The camera refused ${_label(w.prop)} (code ${hex(e.code)}). '
            'C$slot was only partly written; use Undo to put the old settings back.');
      }
      onProgress?.call(i + 1, writes.length);
      await Future.delayed(writeGap);
    }

    // Read back.
    final after = await readSlot(slot);
    if (after.name != look.name) {
      throw CameraException(
          'C$slot name reads back as "${after.name}", not "${look.name}".');
    }
    final finals = <int, int>{
      for (final w in writes)
        if (w.prop != FujiProp.slotName) w.prop: decodeU16(w.bytes),
    };
    finals.addAll({
      for (final e in look.values.entries)
        if (finals.containsKey(e.key)) e.key: e.value,
    });
    for (final e in finals.entries) {
      final actual = after.values[e.key];
      if (actual == null || !readBackMatches(e.key, e.value, actual)) {
        throw CameraException(
            '${_label(e.key)} in C$slot reads back as $actual, expected ${e.value}.');
      }
    }
  }

  static String _label(int prop) =>
      const {
        FujiProp.slotName: 'the slot name',
        FujiProp.filmSimulation: 'film simulation',
        FujiProp.dRangePriority: 'D-Range Priority',
        FujiProp.dynamicRange: 'dynamic range',
        FujiProp.grain: 'grain effect',
        FujiProp.colourChrome: 'Colour Chrome Effect',
        FujiProp.colourChromeBlue: 'Colour Chrome FX Blue',
        FujiProp.smoothSkin: 'smooth skin',
        FujiProp.whiteBalance: 'white balance',
        FujiProp.kelvin: 'colour temperature',
        FujiProp.wbShiftRed: 'WB shift red',
        FujiProp.wbShiftBlue: 'WB shift blue',
        FujiProp.highlights: 'highlights',
        FujiProp.shadows: 'shadows',
        FujiProp.colour: 'colour',
        FujiProp.sharpness: 'sharpness',
        FujiProp.noiseReduction: 'noise reduction',
        FujiProp.clarity: 'clarity',
      }[prop] ??
      hex(prop);
}

/// What happened in one transfer, kept so it can be undone.
class TransferResult {
  final int slot;
  final SlotSnapshot previous;
  final File backupFile;
  TransferResult(this.slot, this.previous, this.backupFile);
}

/// The whole send: back up all seven slots, write one, verify the rest did not move.
Future<TransferResult> sendLookToSlot({
  required FujiCamera camera,
  required int slot,
  required SlotLook look,
  required Directory backupDir,
  void Function(String status)? onStatus,
}) async {
  onStatus?.call('Backing up C1–C7');
  final before = await camera.readAllSlots();
  await backupDir.create(recursive: true);
  final stamp =
      DateTime.now().toIso8601String().replaceAll(':', '-').split('.').first;
  final file = File('${backupDir.path}/slots-$stamp.json');
  await file.writeAsString(const JsonEncoder.withIndent('  ').convert({
    'model': camera.info.model,
    'firmware': camera.info.firmware,
    'taken': DateTime.now().toIso8601String(),
    'slots': [for (final s in before) s.toJson()],
  }));

  onStatus?.call('Writing C$slot');
  await camera.writeSlot(slot, look,
      onProgress: (d, t) => onStatus?.call('Writing C$slot ($d of $t)'));

  onStatus?.call('Checking the other slots');
  for (final b in before) {
    if (b.slot == slot) continue;
    final now = await camera.readSlot(b.slot);
    final same = now.name == b.name &&
        b.values.entries.every((e) => now.values[e.key] == e.value);
    if (!same) {
      throw CameraException(
          'C${b.slot} changed while writing C$slot. A backup of all slots is in ${file.path}.');
    }
  }
  return TransferResult(slot, before[slot - 1], file);
}
