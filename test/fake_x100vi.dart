import 'dart:typed_data';

import 'package:fuji_recipes/camera/fuji_slots.dart';
import 'package:fuji_recipes/camera/ptp.dart';

/// A simulated X100VI in USB RAW CONV./BACKUP RESTORE mode, with the slot
/// behaviour measured on real cameras (see lib/camera/fuji_slots.dart).
class FakeX100VI implements PtpTransport {
  String model;
  bool rawConvMode;

  /// Returns data in reads of at most this many bytes, to test reassembly.
  final int maxPacket;

  int selector = 7;
  final List<String> names = List.filled(7, '');
  final List<Map<int, int>> slots = List.generate(
      7,
      (i) => {
            for (final p in FujiProp.slotValues) p: 0,
          }
            ..[FujiProp.filmSimulation] = 1
            ..[FujiProp.dynamicRange] = 100
            ..[FujiProp.grain] = kGrainOffSmall
            ..[FujiProp.colourChrome] = 1
            ..[FujiProp.colourChromeBlue] = 1
            ..[FujiProp.smoothSkin] = 1
            ..[FujiProp.whiteBalance] = 2
            ..[FujiProp.kelvin] = 6500
            ..[FujiProp.noiseReduction] = 0x2000
            ..[FujiProp.imageSize] = 7
            ..[FujiProp.imageQuality] = 4);

  /// Every SetDevicePropValue, in order: (prop, value).
  final List<(int, int)> writeLog = [];

  /// Makes the camera refuse writes to this property.
  int? refuseProp;

  FakeX100VI(
      {this.model = 'X100VI', this.rawConvMode = true, this.maxPacket = 64});

  bool sessionOpen = false;
  final List<int> _out = [];
  _Pending? _awaitingData;

  @override
  Future<void> close() async {}

  @override
  Future<Uint8List> read(int maxLength) async {
    if (_out.isEmpty) throw StateError('Host read with nothing queued');
    final n =
        [maxLength, maxPacket, _out.length].reduce((a, b) => a < b ? a : b);
    final chunk = Uint8List.fromList(_out.sublist(0, n));
    _out.removeRange(0, n);
    return chunk;
  }

  @override
  Future<void> write(Uint8List data) async {
    final b = ByteData.sublistView(data);
    final type = b.getUint16(4, Endian.little);
    final code = b.getUint16(6, Endian.little);
    final tid = b.getUint32(8, Endian.little);
    final payload = Uint8List.sublistView(data, 12);
    if (type == 2) {
      final p = _awaitingData!;
      _awaitingData = null;
      _respond(code, tid, _setProp(p.prop, payload));
      return;
    }
    final params = [
      for (var o = 0; o + 4 <= payload.length; o += 4)
        ByteData.sublistView(payload).getUint32(o, Endian.little),
    ];
    switch (code) {
      case PtpOp.openSession:
        if (sessionOpen) return _respond(code, tid, PtpRc.sessionAlreadyOpen);
        sessionOpen = true;
        return _respond(code, tid, PtpRc.ok);
      case PtpOp.closeSession:
        sessionOpen = false;
        return _respond(code, tid, PtpRc.ok);
      case PtpOp.getDeviceInfo:
        _data(code, tid, _deviceInfo());
        return _respond(code, tid, PtpRc.ok);
      case PtpOp.getDevicePropValue:
        final v = _getProp(params[0]);
        if (v == null) return _respond(code, tid, PtpRc.devicePropNotSupported);
        _data(code, tid, v);
        return _respond(code, tid, PtpRc.ok);
      case PtpOp.setDevicePropValue:
        _awaitingData = _Pending(params[0]);
        return;
      default:
        return _respond(code, tid, PtpRc.operationNotSupported);
    }
  }

  Uint8List? _getProp(int prop) {
    if (!rawConvMode) return null;
    if (prop == FujiProp.slotSelect) return encodeU16(selector);
    if (prop == FujiProp.usbMode) return encodeU16(kUsbModeRawConvBackup);
    if (prop == FujiProp.slotName) return encodePtpString(names[selector - 1]);
    final v = slots[selector - 1][prop];
    return v == null ? null : encodeU16(v);
  }

  int _setProp(int prop, Uint8List data) {
    if (!rawConvMode) return PtpRc.devicePropNotSupported;
    if (prop == refuseProp) return PtpRc.invalidDevicePropValue;
    if (prop == FujiProp.slotSelect) {
      final v = decodeU16(data);
      if (v < 1 || v > 7) return PtpRc.invalidDevicePropValue;
      selector = v;
      return PtpRc.ok;
    }
    final slot = slots[selector - 1];
    if (prop == FujiProp.slotName) {
      final name = decodePtpString(data);
      if (name.length > 25) return PtpRc.invalidDevicePropValue;
      names[selector - 1] = name;
      writeLog.add((prop, -1));
      return PtpRc.ok;
    }
    if (!slot.containsKey(prop)) return PtpRc.devicePropNotSupported;
    final v = decodeU16(data);
    final sim = slot[FujiProp.filmSimulation]!;
    final mono = kMonoSims.contains(sim);
    if (mono &&
        {
          FujiProp.colour,
          FujiProp.colourChrome,
          FujiProp.colourChromeBlue,
          FujiProp.wbShiftRed,
          FujiProp.wbShiftBlue
        }.contains(prop)) {
      return PtpRc.invalidDevicePropValue;
    }
    if (slot[FujiProp.dRangePriority] != 0 &&
        {FujiProp.dynamicRange, FujiProp.highlights, FujiProp.shadows}
            .contains(prop)) {
      return PtpRc.invalidDevicePropValue;
    }
    if (prop == FujiProp.grain) {
      if (v < 1 || v > 5) return PtpRc.invalidDevicePropValue;
      if (v == 1) {
        final old = slot[prop]!;
        final large = old == 4 || old == 5 || old == kGrainOffLarge;
        slot[prop] = large ? kGrainOffLarge : kGrainOffSmall;
      } else {
        slot[prop] = v;
      }
    } else if (prop == FujiProp.whiteBalance) {
      slot[prop] = v;
      // Changing WB recalls that mode's own shift.
      slot[FujiProp.wbShiftRed] = 0;
      slot[FujiProp.wbShiftBlue] = 0;
    } else if (prop == FujiProp.kelvin) {
      slot[prop] = v;
      slot[FujiProp.wbShiftRed] = 0;
      slot[FujiProp.wbShiftBlue] = 0;
    } else {
      slot[prop] = v;
    }
    writeLog.add((prop, v));
    return PtpRc.ok;
  }

  Uint8List _deviceInfo() {
    final b = BytesBuilder();
    void u16(int v) => b.add(encodeU16(v));
    void u32(int v) => b.add(
        (ByteData(4)..setUint32(0, v, Endian.little)).buffer.asUint8List());
    void arr(List<int> xs) {
      u32(xs.length);
      xs.forEach(u16);
    }

    u16(100);
    u32(6);
    u16(100);
    b.add(encodePtpString(''));
    u16(0);
    arr([0x1001, 0x1002, 0x1003, 0x1015, 0x1016]);
    arr([]);
    arr(rawConvMode
        ? [
            FujiProp.usbMode,
            FujiProp.slotSelect,
            FujiProp.slotName,
            ...FujiProp.slotValues
          ]
        : [0x5001]);
    arr([]);
    arr([]);
    b.add(encodePtpString('FUJIFILM'));
    b.add(encodePtpString(model));
    b.add(encodePtpString('1.31'));
    b.add(encodePtpString('0000'));
    return b.toBytes();
  }

  void _data(int code, int tid, Uint8List payload) =>
      _out.addAll(_container(2, code, tid, payload));
  void _respond(int code, int tid, int rc) =>
      _out.addAll(_container(3, rc, tid, Uint8List(0)));

  static Uint8List _container(int type, int code, int tid, Uint8List payload) {
    final h = ByteData(12)
      ..setUint32(0, 12 + payload.length, Endian.little)
      ..setUint16(4, type, Endian.little)
      ..setUint16(6, code, Endian.little)
      ..setUint32(8, tid, Endian.little);
    return Uint8List.fromList([...h.buffer.asUint8List(), ...payload]);
  }
}

class _Pending {
  final int prop;
  _Pending(this.prop);
}
