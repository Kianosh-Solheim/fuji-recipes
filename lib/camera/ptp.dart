import 'dart:typed_data';

/// A raw USB pipe to a PTP device: one bulk OUT and one bulk IN endpoint.
abstract class PtpTransport {
  /// Sends one bulk OUT transfer.
  Future<void> write(Uint8List data);

  /// Reads one bulk IN transfer of at most [maxLength] bytes. May return
  /// fewer bytes, or none for a zero-length packet.
  Future<Uint8List> read(int maxLength);

  Future<void> close();
}

/// PTP operation and response codes used here (ISO 15740).
class PtpOp {
  static const getDeviceInfo = 0x1001;
  static const openSession = 0x1002;
  static const closeSession = 0x1003;
  static const getDevicePropValue = 0x1015;
  static const setDevicePropValue = 0x1016;
}

class PtpRc {
  static const ok = 0x2001;
  static const generalError = 0x2002;
  static const sessionNotOpen = 0x2003;
  static const operationNotSupported = 0x2005;
  static const devicePropNotSupported = 0x200A;
  static const deviceBusy = 0x2019;
  static const invalidDevicePropValue = 0x201C;
  static const sessionAlreadyOpen = 0x201E;
}

class PtpException implements Exception {
  final String operation;
  final int code;
  PtpException(this.operation, this.code);

  @override
  String toString() =>
      '$operation was refused by the camera (0x${code.toRadixString(16).toUpperCase()})';
}

class PtpResponse {
  final int code;
  final List<int> params;
  final Uint8List data;
  PtpResponse(this.code, this.params, this.data);
}

/// Container types on the bulk pipe.
class _Type {
  static const command = 1;
  static const data = 2;
  static const response = 3;
}

/// What GetDeviceInfo reports, reduced to what the app needs.
class PtpDeviceInfo {
  final String manufacturer;
  final String model;
  final String firmware;
  final Set<int> operations;
  final Set<int> properties;
  PtpDeviceInfo({
    required this.manufacturer,
    required this.model,
    required this.firmware,
    required this.operations,
    required this.properties,
  });

  static PtpDeviceInfo parse(Uint8List data) {
    final r = PtpReader(data);
    r.u16(); // standard version
    r.u32(); // vendor extension id
    r.u16(); // vendor extension version
    r.string(); // vendor extension description
    r.u16(); // functional mode
    final ops = r.u16Array().toSet();
    r.u16Array(); // events
    final props = r.u16Array().toSet();
    r.u16Array(); // capture formats
    r.u16Array(); // image formats
    final manufacturer = r.string();
    final model = r.string();
    final firmware = r.string();
    return PtpDeviceInfo(
      manufacturer: manufacturer,
      model: model,
      firmware: firmware,
      operations: ops,
      properties: props,
    );
  }
}

/// Little-endian reader for PTP datasets.
class PtpReader {
  final ByteData _b;
  int offset = 0;
  PtpReader(Uint8List data) : _b = ByteData.sublistView(data);

  int u8() => _b.getUint8(offset++);
  int u16() {
    final v = _b.getUint16(offset, Endian.little);
    offset += 2;
    return v;
  }

  int u32() {
    final v = _b.getUint32(offset, Endian.little);
    offset += 4;
    return v;
  }

  List<int> u16Array() => List.generate(u32(), (_) => u16());

  String string() {
    final n = u8();
    if (n == 0) return '';
    final units = List.generate(n, (_) => u16());
    if (units.isNotEmpty && units.last == 0) units.removeLast();
    return String.fromCharCodes(units);
  }
}

/// Encodes a PTP string: a count of UTF-16 units including the final NUL,
/// then the units little-endian.
Uint8List encodePtpString(String s) {
  if (s.isEmpty) return Uint8List(1);
  final units = [...s.codeUnits, 0];
  final b = ByteData(1 + units.length * 2);
  b.setUint8(0, units.length);
  for (var i = 0; i < units.length; i++) {
    b.setUint16(1 + i * 2, units[i], Endian.little);
  }
  return b.buffer.asUint8List();
}

String decodePtpString(Uint8List data) => PtpReader(data).string();

Uint8List encodeU16(int v) {
  final b = ByteData(2)..setUint16(0, v & 0xFFFF, Endian.little);
  return b.buffer.asUint8List();
}

int decodeU16(Uint8List data) {
  if (data.length < 2) throw const FormatException('Expected a 16-bit value');
  return ByteData.sublistView(data).getUint16(0, Endian.little);
}

/// A PTP session over a bulk pipe. Not safe for concurrent calls.
class PtpSession {
  final PtpTransport transport;
  int _transactionId = 0;
  final List<int> _pending = [];

  static const _chunk = 512 * 1024;

  PtpSession(this.transport);

  Future<void> open() async {
    _transactionId = 0;
    var r = await _transact(PtpOp.openSession, [1], null, 'OpenSession');
    if (r.code == PtpRc.sessionAlreadyOpen) {
      // A previous program left the session open: close it and start again.
      await _transact(PtpOp.closeSession, const [], null, 'CloseSession');
      _transactionId = 0;
      r = await _transact(PtpOp.openSession, [1], null, 'OpenSession');
    }
    _check(r, 'OpenSession');
  }

  Future<void> close() async {
    try {
      await _transact(PtpOp.closeSession, const [], null, 'CloseSession');
    } catch (_) {
      // Closing is best effort; the camera drops the session on disconnect.
    }
  }

  Future<PtpDeviceInfo> deviceInfo() async {
    final r = await transact(PtpOp.getDeviceInfo, name: 'GetDeviceInfo');
    return PtpDeviceInfo.parse(r.data);
  }

  Future<Uint8List> getProp(int prop) async {
    final r = await transact(PtpOp.getDevicePropValue,
        params: [prop], name: 'Reading ${hex(prop)}');
    return r.data;
  }

  Future<void> setProp(int prop, Uint8List value) async {
    await transact(PtpOp.setDevicePropValue,
        params: [prop], data: value, name: 'Writing ${hex(prop)}');
  }

  /// Runs one transaction and throws [PtpException] unless the camera answers OK.
  Future<PtpResponse> transact(int op,
      {List<int> params = const [], Uint8List? data, String? name}) async {
    final label = name ?? 'Operation ${hex(op)}';
    final r = await _transact(op, params, data, label);
    _check(r, label);
    return r;
  }

  void _check(PtpResponse r, String label) {
    if (r.code != PtpRc.ok) throw PtpException(label, r.code);
  }

  Future<PtpResponse> _transact(
      int op, List<int> params, Uint8List? data, String label) async {
    final tid = _transactionId;
    _transactionId = op == PtpOp.openSession && tid == 0 ? 1 : tid + 1;

    await transport.write(_container(_Type.command, op, tid, _params(params)));
    if (data != null) {
      await transport.write(_container(_Type.data, op, tid, data));
    }

    var incoming = Uint8List(0);
    while (true) {
      final c = await _readContainer();
      final type = c.getUint16(4, Endian.little);
      final payload = Uint8List.sublistView(c, 12);
      if (type == _Type.data) {
        incoming = Uint8List.fromList(payload);
        continue;
      }
      if (type == _Type.response) {
        final code = c.getUint16(6, Endian.little);
        final ps = <int>[
          for (var o = 0; o + 4 <= payload.length; o += 4)
            ByteData.sublistView(payload).getUint32(o, Endian.little),
        ];
        return PtpResponse(code, ps, incoming);
      }
      // Anything else (events on the bulk pipe) is ignored.
    }
  }

  Future<ByteData> _readContainer() async {
    // Header first.
    while (_pending.length < 12) {
      final got = await transport.read(_chunk);
      _pending.addAll(got);
    }
    final length =
        ByteData.sublistView(Uint8List.fromList(_pending.sublist(0, 4)))
            .getUint32(0, Endian.little);
    if (length < 12) {
      _pending.clear();
      throw const FormatException('Camera sent a malformed PTP container');
    }
    while (_pending.length < length) {
      final got = await transport.read(_chunk);
      _pending.addAll(got);
    }
    final bytes = Uint8List.fromList(_pending.sublist(0, length));
    _pending.removeRange(0, length);
    return ByteData.sublistView(bytes);
  }

  static Uint8List _params(List<int> params) {
    final b = ByteData(params.length * 4);
    for (var i = 0; i < params.length; i++) {
      b.setUint32(i * 4, params[i], Endian.little);
    }
    return b.buffer.asUint8List();
  }

  static Uint8List _container(int type, int code, int tid, Uint8List payload) {
    final b = BytesBuilder(copy: false);
    final h = ByteData(12)
      ..setUint32(0, 12 + payload.length, Endian.little)
      ..setUint16(4, type, Endian.little)
      ..setUint16(6, code, Endian.little)
      ..setUint32(8, tid, Endian.little);
    b.add(h.buffer.asUint8List());
    b.add(payload);
    return b.toBytes();
  }
}

String hex(int v) => '0x${v.toRadixString(16).toUpperCase().padLeft(4, '0')}';

/// Hex helpers for storing raw property bytes in backups.
String bytesToHex(List<int> b) =>
    b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();

Uint8List hexToBytes(String s) => Uint8List.fromList([
      for (var i = 0; i + 1 < s.length; i += 2)
        int.parse(s.substring(i, i + 2), radix: 16),
    ]);
