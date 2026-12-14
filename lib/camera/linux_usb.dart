import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';

import 'package:ffi/ffi.dart';

import 'fuji_camera.dart';
import 'ptp.dart';

/// Fujifilm's USB vendor id.
const kFujifilmVendorId = 0x04CB;

/// A Fujifilm camera found on the USB bus.
class UsbCameraInfo {
  final String sysfsPath;
  final int bus;
  final int device;
  final int productId;
  final String product;
  final int interfaceNumber;
  final int bulkIn;
  final int bulkOut;
  UsbCameraInfo({
    required this.sysfsPath,
    required this.bus,
    required this.device,
    required this.productId,
    required this.product,
    required this.interfaceNumber,
    required this.bulkIn,
    required this.bulkOut,
  });

  String get devNode =>
      '/dev/bus/usb/${bus.toString().padLeft(3, '0')}/${device.toString().padLeft(3, '0')}';
}

/// Finds Fujifilm cameras that expose a still-image (PTP) interface, from sysfs.
List<UsbCameraInfo> findFujifilmCameras(
    {String root = '/sys/bus/usb/devices'}) {
  final out = <UsbCameraInfo>[];
  final dir = Directory(root);
  if (!dir.existsSync()) return out;
  String? read(String path) {
    try {
      return File(path).readAsStringSync().trim();
    } catch (_) {
      return null;
    }
  }

  for (final dev in dir.listSync()) {
    final p = dev.path;
    if (p.contains(':')) continue; // interfaces, not devices
    final vid = int.tryParse(read('$p/idVendor') ?? '', radix: 16);
    if (vid != kFujifilmVendorId) continue;
    final bus = int.tryParse(read('$p/busnum') ?? '');
    final devnum = int.tryParse(read('$p/devnum') ?? '');
    final pid = int.tryParse(read('$p/idProduct') ?? '', radix: 16) ?? 0;
    if (bus == null || devnum == null) continue;
    final name = p.split('/').last;
    // Interface folders are named like "1-2:1.0".
    for (final iface in dir.listSync()) {
      final ip = iface.path;
      if (!ip.split('/').last.startsWith('$name:')) continue;
      if (read('$ip/bInterfaceClass') != '06') continue; // still image
      int? inEp, outEp;
      for (final ep in Directory(ip).listSync()) {
        if (!ep.path.split('/').last.startsWith('ep_')) continue;
        if (read('${ep.path}/type') != 'Bulk') continue;
        final addr =
            int.tryParse(read('${ep.path}/bEndpointAddress') ?? '', radix: 16);
        if (addr == null) continue;
        if (addr & 0x80 != 0) {
          inEp ??= addr;
        } else {
          outEp ??= addr;
        }
      }
      final ifNum = int.tryParse(read('$ip/bInterfaceNumber') ?? '', radix: 16);
      if (inEp == null || outEp == null || ifNum == null) continue;
      out.add(UsbCameraInfo(
        sysfsPath: p,
        bus: bus,
        device: devnum,
        productId: pid,
        product: read('$p/product') ?? 'Fujifilm camera',
        interfaceNumber: ifNum,
        bulkIn: inEp,
        bulkOut: outEp,
      ));
      break;
    }
  }
  return out;
}

// --- libc and usbfs through dart:ffi -------------------------------------

final class _BulkTransfer extends Struct {
  @Uint32()
  external int ep;
  @Uint32()
  external int len;
  @Uint32()
  external int timeout;
  external Pointer<Void> data;
}

final class _UsbIoctl extends Struct {
  @Int32()
  external int ifno;
  @Int32()
  external int ioctlCode;
  external Pointer<Void> data;
}

int _ioc(int dir, int nr, int size) =>
    (dir << 30) | (size << 16) | (0x55 << 8) | nr;
final _claimInterface = _ioc(2, 15, 4);
final _releaseInterface = _ioc(2, 16, 4);
final _bulk = _ioc(3, 2, sizeOf<_BulkTransfer>());
final _usbIoctl = _ioc(3, 18, sizeOf<_UsbIoctl>());
const _disconnect = (0x55 << 8) | 22; // _IO('U', 22)

const _oRdwr = 2;
const _oCloexec = 0x80000;
const _eacces = 13;
const _ebusy = 16;
const _enodata = 61;
const _etimedout = 110;
const _enodev = 19;

class _Libc {
  final DynamicLibrary lib = DynamicLibrary.process();
  late final open = lib.lookupFunction<Int32 Function(Pointer<Utf8>, Int32),
      int Function(Pointer<Utf8>, int)>('open');
  late final close =
      lib.lookupFunction<Int32 Function(Int32), int Function(int)>('close');
  late final ioctl = lib.lookupFunction<
      Int32 Function(Int32, UnsignedLong, VarArgs<(Pointer<Void>,)>),
      int Function(int, int, Pointer<Void>)>('ioctl');
  late final _errno =
      lib.lookupFunction<Pointer<Int32> Function(), Pointer<Int32> Function()>(
          '__errno_location');
  int get errno => _errno().value;
}

_Libc? _libcInstance;
_Libc get _libc => _libcInstance ??= _Libc();

/// PTP over Linux usbfs (/dev/bus/usb), with no extra libraries.
class LinuxUsbTransport implements PtpTransport {
  final UsbCameraInfo camera;
  final int _fd;
  final int timeoutMs;
  bool _closed = false;

  LinuxUsbTransport._(this.camera, this._fd, this.timeoutMs);

  /// Opens the camera and claims its PTP interface.
  static LinuxUsbTransport open(UsbCameraInfo camera, {int timeoutMs = 5000}) {
    final path = camera.devNode.toNativeUtf8();
    final fd = _libc.open(path, _oRdwr | _oCloexec);
    calloc.free(path);
    if (fd < 0) {
      final e = _libc.errno;
      if (e == _eacces) {
        throw CameraException(
            'No permission to use the camera over USB. Add the udev rule from the '
            'README (one-time setup), then unplug and reconnect the camera.');
      }
      throw CameraException(
          'Could not open the camera (${camera.devNode}, error $e).');
    }
    final ifno = calloc<Uint32>()..value = camera.interfaceNumber;
    try {
      var rc = _libc.ioctl(fd, _claimInterface, ifno.cast());
      if (rc < 0 && _libc.errno == _ebusy) {
        // A kernel driver holds it: ask usbfs to detach it, then try again.
        final req = calloc<_UsbIoctl>()
          ..ref.ifno = camera.interfaceNumber
          ..ref.ioctlCode = _disconnect
          ..ref.data = nullptr;
        _libc.ioctl(fd, _usbIoctl, req.cast());
        calloc.free(req);
        rc = _libc.ioctl(fd, _claimInterface, ifno.cast());
      }
      if (rc < 0) {
        final e = _libc.errno;
        _libc.close(fd);
        if (e == _ebusy) {
          throw CameraException(
              'Another program is using the camera. Eject it in the file manager '
              '(or close any photo import tool), then try again.');
        }
        throw CameraException(
            'Could not claim the camera\'s USB interface (error $e).');
      }
    } finally {
      calloc.free(ifno);
    }
    return LinuxUsbTransport._(camera, fd, timeoutMs);
  }

  int _transfer(int ep, Pointer<Uint8> buf, int len) {
    final t = calloc<_BulkTransfer>()
      ..ref.ep = ep
      ..ref.len = len
      ..ref.timeout = timeoutMs
      ..ref.data = buf.cast();
    try {
      final n = _libc.ioctl(_fd, _bulk, t.cast());
      if (n < 0) {
        final e = _libc.errno;
        if (e == _etimedout)
          throw CameraException('The camera stopped answering (timeout).');
        if (e == _enodev || e == _enodata) {
          throw CameraException('The camera was disconnected.');
        }
        throw CameraException('USB transfer failed (error $e).');
      }
      return n;
    } finally {
      calloc.free(t);
    }
  }

  @override
  Future<void> write(Uint8List data) async {
    if (_closed) throw StateError('closed');
    final buf = calloc<Uint8>(data.length);
    try {
      buf.asTypedList(data.length).setAll(0, data);
      var sent = 0;
      while (sent < data.length) {
        sent += _transfer(camera.bulkOut, buf + sent, data.length - sent);
      }
    } finally {
      calloc.free(buf);
    }
  }

  @override
  Future<Uint8List> read(int maxLength) async {
    if (_closed) throw StateError('closed');
    final buf = calloc<Uint8>(maxLength);
    try {
      final n = _transfer(camera.bulkIn, buf, maxLength);
      return Uint8List.fromList(buf.asTypedList(n));
    } finally {
      calloc.free(buf);
    }
  }

  @override
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    final ifno = calloc<Uint32>()..value = camera.interfaceNumber;
    _libc.ioctl(_fd, _releaseInterface, ifno.cast());
    calloc.free(ifno);
    _libc.close(_fd);
  }
}

/// Opens the first connected Fujifilm camera.
LinuxUsbTransport openFirstFujifilmCamera() {
  if (!Platform.isLinux) {
    throw CameraException('Sending over USB works in the Linux app for now.');
  }
  final cams = findFujifilmCameras();
  if (cams.isEmpty) {
    throw CameraException(
        'No Fujifilm camera found. Connect it with a USB-C cable, switch it on, '
        'and check that CONNECTION MODE is USB RAW CONV./BACKUP RESTORE.');
  }
  return LinuxUsbTransport.open(cams.first);
}
