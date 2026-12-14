import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart' show rootBundle;
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'recipe_store.dart';

/// Small web server that hosts the Film Lab editor.
///
/// The editor itself (HTML/JS/WebGL, in assets/editor) runs in a browser:
/// the app's own web view on Android, or any browser on the same Wi-Fi.
/// This server hands it the editor files, the photo folder, the recipes,
/// and a place to save edits and exports.
///
/// Every request needs the access key, given once as ?k=… in the link and
/// then kept in a cookie. Other computers can only connect when
/// [lanEnabled] is on; otherwise the server listens on this device only.
class FilmLabServer {
  static const _prefRoot = 'filmlab_photo_root';
  static const _prefExport = 'filmlab_export_dir';
  static const _prefLan = 'filmlab_lan';
  static const _prefKey = 'filmlab_key';
  static const basePort = 8765;

  final RecipeStore recipes;

  /// Called on Android to put an exported JPEG in the gallery. Returns where it went.
  final Future<String> Function(File jpeg)? saveToGallery;

  /// Called before touching the photo folder; returns false if access is missing.
  final Future<bool> Function()? hasStorageAccess;

  /// Export progress reported by the editor (state, name, label, percent, remaining).
  final void Function(Map<String, dynamic> progress)? onProgress;

  /// Called when the editor picks another photo folder.
  final void Function()? onRootChanged;

  FilmLabServer(this.recipes, {this.saveToGallery, this.hasStorageAccess, this.onProgress, this.onRootChanged});

  HttpServer? _server;
  late Directory photoRoot;
  late Directory exportDir;
  late Directory _data;
  late String key;
  bool lanEnabled = false;
  int port = basePort;
  final _thumbQueue = _Serial();

  String get localUrl => 'http://127.0.0.1:$port/?k=$key';
  String lanUrl(String ip) => 'http://$ip:$port/?k=$key';

  /// The 3D camera guide, served next to the editor.
  String get guideUrl => 'http://127.0.0.1:$port/guide/?k=$key';
  String guideLanUrl(String ip) => 'http://$ip:$port/guide/?k=$key';
  bool get running => _server != null;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    key = prefs.getString(_prefKey) ?? _newKey();
    await prefs.setString(_prefKey, key);
    lanEnabled = prefs.getBool(_prefLan) ?? false;

    final support = await getApplicationSupportDirectory();
    _data = Directory(p.join(support.path, 'film_lab'));
    await Directory(p.join(_data.path, 'thumbs')).create(recursive: true);
    await Directory(p.join(_data.path, 'edits')).create(recursive: true);

    photoRoot = Directory(prefs.getString(_prefRoot) ?? _defaultPhotoRoot());
    exportDir = Directory(prefs.getString(_prefExport) ?? _defaultExportDir());
  }

  static String _newKey() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    final r = Random.secure();
    return List.generate(6, (_) => chars[r.nextInt(chars.length)]).join();
  }

  static String _defaultPhotoRoot() {
    if (Platform.isAndroid) {
      const dcim = '/storage/emulated/0/DCIM';
      return Directory(dcim).existsSync() ? dcim : '/storage/emulated/0';
    }
    final home = Platform.environment['HOME'] ?? '/';
    final pics = p.join(home, 'Pictures');
    return Directory(pics).existsSync() ? pics : home;
  }

  static String _defaultExportDir() {
    if (Platform.isAndroid) return '/storage/emulated/0/Pictures/Film Lab';
    final home = Platform.environment['HOME'] ?? '/';
    return p.join(home, 'Pictures', 'Film Lab');
  }

  Future<void> setPhotoRoot(String path) async {
    photoRoot = Directory(path);
    (await SharedPreferences.getInstance()).setString(_prefRoot, path);
  }

  Future<void> setExportDir(String path) async {
    exportDir = Directory(path);
    (await SharedPreferences.getInstance()).setString(_prefExport, path);
  }

  Future<void> setLan(bool on) async {
    lanEnabled = on;
    (await SharedPreferences.getInstance()).setBool(_prefLan, on);
    await stop();
    await start();
  }

  Future<void> start() async {
    if (_server != null) return;
    final address = lanEnabled ? InternetAddress.anyIPv4 : InternetAddress.loopbackIPv4;
    for (var i = 0; i < 10; i++) {
      try {
        _server = await HttpServer.bind(address, basePort + i, shared: true);
        port = basePort + i;
        break;
      } on SocketException {
        continue;
      }
    }
    final server = _server;
    if (server == null) throw const SocketException('No free port for Film Lab');
    server.listen((req) => _handle(req).catchError((Object e) => _error(req, e)));
  }

  Future<void> stop() async {
    await _server?.close(force: true);
    _server = null;
  }

  /// IPv4 addresses other devices on the network can reach.
  Future<List<String>> lanAddresses() async {
    final out = <String>[];
    for (final iface in await NetworkInterface.list(type: InternetAddressType.IPv4)) {
      for (final a in iface.addresses) {
        if (!a.isLoopback && !a.isLinkLocal) out.add(a.address);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- requests

  Future<void> _handle(HttpRequest req) async {
    final res = req.response;
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Content-Type-Options', 'nosniff');

    final given = req.uri.queryParameters['k'];
    final cookie = req.cookies.where((c) => c.name == 'fl').map((c) => c.value).firstOrNull;
    if (given == key) {
      res.cookies.add(Cookie('fl', key)
        ..path = '/'
        ..httpOnly = true
        ..sameSite = SameSite.strict
        ..maxAge = 60 * 60 * 24 * 365);
    } else if (cookie != key) {
      res.statusCode = HttpStatus.forbidden;
      res.headers.contentType = ContentType.html;
      res.write('<!doctype html><meta name="viewport" content="width=device-width">'
          '<body style="font-family:sans-serif;background:#141210;color:#f2ede6;padding:24px">'
          '<h2>Film Lab</h2><p>Open the full link shown in the Fuji Recipes app on your phone '
          '(it ends in <code>?k=…</code>).</p>');
      await res.close();
      return;
    }

    final path = req.uri.path;
    if (path.startsWith('/api/')) {
      await _api(req, path.substring(5));
    } else {
      // A folder (e.g. /guide/) serves its index.html.
      await _asset(req, path.endsWith('/') ? '${path.substring(1)}index.html' : path.substring(1));
    }
  }

  static const _types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.woff2': 'font/woff2',
  };

  Future<void> _asset(HttpRequest req, String rel) async {
    final res = req.response;
    final clean = p.posix.normalize(Uri.decodeComponent(rel));
    if (clean.startsWith('..') || clean.startsWith('/') || clean.startsWith('_')) {
      return _status(res, HttpStatus.notFound, 'Not found');
    }
    try {
      final data = await rootBundle.load('assets/editor/$clean');
      res.headers.set('Content-Type', _types[p.extension(clean)] ?? 'application/octet-stream');
      res.add(data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes));
      await res.close();
    } catch (_) {
      await _status(res, HttpStatus.notFound, 'Not found');
    }
  }

  Future<void> _api(HttpRequest req, String route) async {
    final q = req.uri.queryParameters;
    final res = req.response;
    switch ((req.method, route)) {
      case ('GET', 'info'): {
        return _json(res, {
          'app': 'Fuji Recipes',
          'host': Platform.isAndroid ? 'android' : 'linux',
          'saveLabel': Platform.isAndroid ? 'Save to phone' : 'Save to folder',
          'deviceLabel': Platform.isAndroid ? 'phone' : 'computer',
          'photoRoot': photoRoot.path,
          'canBrowse': true,
        });
      }
      case ('GET', 'folders'): {
        return _folders(res, q['path']);
      }
      case ('PUT', 'root'): {
        final path = p.normalize(q['path'] ?? '');
        if (!_browsable(path) || !await Directory(path).exists()) {
          return _status(res, HttpStatus.forbidden, 'That folder cannot be used');
        }
        await setPhotoRoot(path);
        onRootChanged?.call();
        return _json(res, {'rootName': p.basename(path), 'photoRoot': path});
      }
      case ('GET', 'list'): {
        return _list(res, q['dir'] ?? '');
      }
      case ('GET', 'file'): {
        final f = File(_resolve(q['path']));
        if (!await f.exists()) return _status(res, HttpStatus.notFound, 'No such photo');
        return _sendFile(req, f);
      }
      case ('PUT', 'thumb'): {
        // Thumbnails the browser made (video frames), cached like the others.
        final f = File(_resolve(q['path']));
        if (!await f.exists()) return _status(res, HttpStatus.notFound, 'No such file');
        final body = await _body(req, limit: 2 * 1024 * 1024);
        await (await _thumbCache(q['path'], f)).writeAsBytes(body);
        return _json(res, {'ok': true});
      }
      case ('POST', 'upload/start'): {
        // Streaming export: the editor sends a large file in pieces.
        final id = _newKey() + _newKey();
        final tmp = File(p.join((await getTemporaryDirectory()).path, 'filmlab-upload-$id'));
        await tmp.writeAsBytes(const []);
        _uploads[id] = tmp;
        return _json(res, {'id': id});
      }
      case ('PUT', 'upload'): {
        final tmp = _uploads[q['id']];
        if (tmp == null) return _status(res, HttpStatus.notFound, 'Unknown upload');
        final pos = int.tryParse(q['pos'] ?? '') ?? 0;
        final body = await _body(req, limit: 64 * 1024 * 1024);
        final raf = await tmp.open(mode: FileMode.append);
        try {
          await raf.setPosition(pos);
          await raf.writeFrom(body);
        } finally {
          await raf.close();
        }
        return _json(res, {'ok': true});
      }
      case ('POST', 'upload/finish'): {
        final tmp = _uploads.remove(q['id']);
        if (tmp == null) return _status(res, HttpStatus.notFound, 'Unknown upload');
        final savedTo = await _deliver(tmp, q['name'] ?? 'film-lab.mp4', move: true);
        return _json(res, {'savedTo': savedTo});
      }
      case ('GET', 'thumb'): {
        return _thumb(res, q['path']);
      }
      case ('GET', 'edit'): {
        var f = _editFile(q['path']);
        if (!await f.exists()) {
          final old = _legacyEditFile(q['path']!);
          if (!await old.exists()) return _status(res, HttpStatus.notFound, 'No edit');
          f = await old.copy(f.path);
        }
        res.headers.contentType = ContentType.json;
        res.write(await f.readAsString());
        return res.close();
      }
      case ('PUT', 'edit'): {
        final body = await _body(req);
        jsonDecode(utf8.decode(body)); // reject anything that is not JSON
        await _editFile(q['path']).writeAsBytes(body);
        return _json(res, {'ok': true});
      }
      case ('GET', 'presets'): {
        final f = File(p.join(_data.path, 'presets.json'));
        res.headers.contentType = ContentType.json;
        res.write(await f.exists() ? await f.readAsString() : '[]');
        return res.close();
      }
      case ('PUT', 'presets'): {
        final body = await _body(req);
        if (jsonDecode(utf8.decode(body)) is! List) {
          return _status(res, HttpStatus.badRequest, 'Expected a list');
        }
        await File(p.join(_data.path, 'presets.json')).writeAsBytes(body);
        return _json(res, {'ok': true});
      }
      case ('GET', 'recipes'): {
        final list = await recipes.loadAll();
        return _json(res, [
          for (final r in list) {'name': r.name, 'settings': r.settings, 'tags': r.tags},
        ]);
      }
      case ('POST', 'progress'): {
        final data = jsonDecode(utf8.decode(await _body(req)));
        if (data is Map<String, dynamic>) onProgress?.call(data);
        return _json(res, {'ok': true});
      }
      case ('POST', 'export'): {
        return _export(req, q['name'] ?? 'film-lab.jpg');
      }
      default: {
        return _status(res, HttpStatus.notFound, 'Unknown request');
      }
    }
  }

  /// Resolves a path relative to the photo folder, refusing anything outside it.
  String _resolve(String? rel) {
    final root = p.normalize(photoRoot.absolute.path);
    final full = p.normalize(p.join(root, rel ?? ''));
    if (full != root && !p.isWithin(root, full)) {
      throw const _HttpError(HttpStatus.forbidden, 'Outside the photo folder');
    }
    return full;
  }

  // ---------------------------------------------------------------- folder browser

  /// Top-level places the editor may browse for a photo folder: the phone's
  /// storage and SD cards on Android, the home folder and mounted drives on Linux.
  List<({String label, String path})> _bases() {
    final out = <({String label, String path})>[];
    void add(String label, String path) {
      if (Directory(path).existsSync() && !out.any((b) => b.path == path)) out.add((label: label, path: path));
    }
    if (Platform.isAndroid) {
      add('Phone storage', '/storage/emulated/0');
      try {
        for (final e in Directory('/storage').listSync(followLinks: false)) {
          final n = p.basename(e.path);
          if (e is Directory && n != 'emulated' && n != 'self') add('SD card ($n)', e.path);
        }
      } catch (_) {/* not listable */}
    } else {
      final home = Platform.environment['HOME'] ?? '/';
      final user = Platform.environment['USER'] ?? '';
      add('Home', home);
      for (final m in ['/media/$user', '/run/media/$user', '/mnt']) {
        try {
          for (final e in Directory(m).listSync(followLinks: false)) {
            if (e is Directory) add(p.basename(e.path), e.path);
          }
        } catch (_) {/* no such mount folder */}
      }
    }
    return out;
  }

  bool _browsable(String path) {
    if (path.isEmpty || !p.isAbsolute(path)) return false;
    final n = p.normalize(path);
    if (n == p.normalize(photoRoot.path)) return true;
    return _bases().any((b) => n == b.path || p.isWithin(b.path, n));
  }

  /// Subfolders of [path] (default: the photo folder), for choosing a new photo folder.
  Future<void> _folders(HttpResponse res, String? path) async {
    if (hasStorageAccess != null && !await hasStorageAccess!()) {
      return _status(res, HttpStatus.forbidden,
          'Fuji Recipes needs "All files access" to read your photos. Allow it in the app.');
    }
    final bases = _bases();
    var dir = p.normalize((path == null || path.isEmpty) ? photoRoot.path : path);
    if (!_browsable(dir) || !await Directory(dir).exists()) {
      if (path != null && path.isNotEmpty) return _status(res, HttpStatus.forbidden, 'Outside the places you can browse');
      dir = bases.isNotEmpty ? bases.first.path : photoRoot.path;
    }
    final dirs = <Map<String, Object>>[];
    var photos = 0;
    try {
      await for (final e in Directory(dir).list(followLinks: false)) {
        final name = p.basename(e.path);
        if (name.startsWith('.')) continue;
        if (e is Directory) {
          dirs.add({'name': name, 'path': e.path});
        } else if (e is File && isPhoto(name)) {
          photos++;
        }
      }
    } on FileSystemException {
      return _status(res, HttpStatus.forbidden, 'This folder cannot be opened');
    }
    dirs.sort((a, b) => (a['name'] as String).toLowerCase().compareTo((b['name'] as String).toLowerCase()));
    final parent = p.dirname(dir);
    final base = bases.where((b) => dir == b.path || p.isWithin(b.path, dir)).firstOrNull;
    final places = <Map<String, String>>[];
    void place(String label, String path) {
      if (Directory(path).existsSync()) places.add({'label': label, 'path': path});
    }
    for (final b in bases) {
      place(b.label, b.path);
      if (b == bases.first) {
        if (Platform.isAndroid) {
          place('Camera', p.join(b.path, 'DCIM', 'Camera'));
          place('Pictures', p.join(b.path, 'Pictures'));
          place('Download', p.join(b.path, 'Download'));
        } else {
          place('Pictures', p.join(b.path, 'Pictures'));
          place('Downloads', p.join(b.path, 'Downloads'));
        }
      }
    }
    return _json(res, {
      'path': dir,
      'name': base != null && base.path == dir ? base.label : p.basename(dir),
      'base': base == null ? null : {'label': base.label, 'path': base.path},
      'parent': parent != dir && _browsable(parent) ? parent : null,
      'dirs': dirs,
      'photos': photos,
      'places': places,
      'current': photoRoot.path,
    });
  }

  static const _raw = {
    '.raf', '.dng', '.cr2', '.cr3', '.crw', '.nef', '.nrw', '.arw', '.srf', '.sr2', '.orf',
    '.rw2', '.pef', '.srw', '.x3f', '.3fr', '.iiq', '.erf', '.kdc', '.mrw', '.rwl',
  };
  static const _images = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.hif', '.tif', '.tiff'};
  static const _videos = {'.mov', '.mp4', '.m4v'};

  /// Photos and video clips the editor can open.
  static bool isPhoto(String name) {
    final ext = p.extension(name).toLowerCase();
    return _raw.contains(ext) || _images.contains(ext) || _videos.contains(ext);
  }

  static bool isVideo(String name) => _videos.contains(p.extension(name).toLowerCase());

  Future<void> _list(HttpResponse res, String rel) async {
    if (hasStorageAccess != null && !await hasStorageAccess!()) {
      return _status(res, HttpStatus.forbidden,
          'Fuji Recipes needs "All files access" to read your photos. Allow it in the app.');
    }
    final dir = Directory(_resolve(rel));
    if (!await dir.exists()) return _status(res, HttpStatus.notFound, 'Folder not found');
    final dirs = <Map<String, Object>>[];
    final photos = <Map<String, Object>>[];
    await for (final e in dir.list(followLinks: false)) {
      final name = p.basename(e.path);
      if (name.startsWith('.')) continue;
      final relPath = p.posix.joinAll(p.split(p.relative(e.path, from: photoRoot.absolute.path)));
      if (e is Directory) {
        dirs.add({'type': 'dir', 'name': name, 'path': relPath});
      } else if (e is File && isPhoto(name)) {
        final st = await e.stat();
        photos.add({
          'type': 'image',
          'name': name,
          'path': relPath,
          'size': st.size,
          'mtime': st.modified.millisecondsSinceEpoch,
        });
      }
    }
    dirs.sort((a, b) => (a['name'] as String).toLowerCase().compareTo((b['name'] as String).toLowerCase()));
    photos.sort((a, b) => (b['mtime'] as int).compareTo(a['mtime'] as int));
    const limit = 1500;
    return _json(res, {
      'dir': rel,
      'rootName': p.basename(photoRoot.path),
      'entries': [...dirs, ...photos.take(limit)],
      'truncated': photos.length > limit,
    });
  }

  File _editFile(String? rel) {
    if (rel == null || rel.isEmpty) throw const _HttpError(HttpStatus.badRequest, 'No path');
    // Keyed by the full path, so edits stay with a photo when the photo folder changes.
    return File(p.join(_data.path, 'edits', '${_fnv('abs:${_resolve(rel)}')}.json'));
  }

  /// Where edits were kept before they were keyed by full path.
  File _legacyEditFile(String rel) => File(p.join(_data.path, 'edits', '${_fnv(rel)}.json'));

  final _uploads = <String, File>{};

  Future<File> _thumbCache(String? rel, File f) async {
    final st = await f.stat();
    return File(p.join(_data.path, 'thumbs', '${_fnv('${f.absolute.path}|${st.modified.millisecondsSinceEpoch}')}.png'));
  }

  /// Sends a file, honouring Range requests so the browser can seek in videos.
  Future<void> _sendFile(HttpRequest req, File f) async {
    final res = req.response;
    final len = await f.length();
    res.headers.set('Accept-Ranges', 'bytes');
    res.headers.set('Content-Type', isVideo(f.path) ? 'video/${p.extension(f.path).toLowerCase() == '.mov' ? 'quicktime' : 'mp4'}' : 'application/octet-stream');
    final range = req.headers.value(HttpHeaders.rangeHeader);
    final m = range == null ? null : RegExp(r'bytes=(\d*)-(\d*)').firstMatch(range);
    if (m != null && len > 0) {
      var start = int.tryParse(m.group(1) ?? '') ?? -1;
      var end = int.tryParse(m.group(2) ?? '') ?? (len - 1);
      if (start < 0) {
        // "bytes=-N": the last N bytes.
        start = (len - end).clamp(0, len - 1);
        end = len - 1;
      }
      end = end.clamp(start, len - 1);
      res.statusCode = HttpStatus.partialContent;
      res.headers.set('Content-Range', 'bytes $start-$end/$len');
      res.headers.contentLength = end - start + 1;
      await res.addStream(f.openRead(start, end + 1));
      return res.close();
    }
    res.headers.contentLength = len;
    await res.addStream(f.openRead());
    return res.close();
  }

  Future<void> _thumb(HttpResponse res, String? rel) async {
    final f = File(_resolve(rel));
    if (!await f.exists()) return _status(res, HttpStatus.notFound, 'No such photo');
    final cache = await _thumbCache(rel, f);
    if (isVideo(f.path) && !await cache.exists()) return _status(res, HttpStatus.notFound, 'No preview yet');
    if (!await cache.exists()) {
      final png = await _thumbQueue.run(() => makeThumbnail(f));
      if (png == null) return _status(res, HttpStatus.notFound, 'No preview');
      await cache.writeAsBytes(png);
    }
    res.headers.set('Content-Type', 'image/png');
    res.headers.set('Cache-Control', 'private, max-age=31536000');
    await res.addStream(cache.openRead());
    await res.close();
  }

  Future<void> _export(HttpRequest req, String name) async {
    final safeName = p.basename(name).replaceAll(RegExp(r'[^\w.\- ]'), '_');
    // Videos can be large; photos stay well under this.
    final bytes = await _body(req, limit: 1536 * 1024 * 1024);
    final tmp = File(p.join((await getTemporaryDirectory()).path, safeName));
    await tmp.writeAsBytes(bytes);
    final savedTo = await _deliver(tmp, safeName, move: true);
    return _json(req.response, {'savedTo': savedTo});
  }

  /// Puts a finished export where it belongs: photos and videos in the gallery on
  /// Android, other files (LUTs) in Download/Film Lab; on Linux all in the export folder.
  Future<String> _deliver(File tmp, String name, {bool move = false}) async {
    final safeName = p.basename(name).replaceAll(RegExp(r'[^\w.\- ]'), '_');
    final ext = p.extension(safeName).toLowerCase();
    final media = ext == '.jpg' || ext == '.jpeg' || isVideo(safeName);
    try {
      if (saveToGallery != null && media) {
        final named = File(p.join(tmp.parent.path, safeName));
        final file = tmp.path == named.path ? tmp : await tmp.rename(named.path);
        try {
          return await saveToGallery!(file);
        } finally {
          await file.delete().catchError((_) => file);
        }
      }
      final dir = Platform.isAndroid && !media
          ? Directory('/storage/emulated/0/Download/Film Lab')
          : exportDir;
      await dir.create(recursive: true);
      var target = File(p.join(dir.path, safeName));
      var n = 2;
      while (await target.exists()) {
        target = File(p.join(dir.path, '${p.basenameWithoutExtension(safeName)}-${n++}$ext'));
      }
      if (move) {
        try {
          await tmp.rename(target.path);
        } on FileSystemException {
          await tmp.copy(target.path);
          await tmp.delete();
        }
      } else {
        await tmp.copy(target.path);
      }
      return dir.path;
    } finally {
      if (await tmp.exists() && move) await tmp.delete().catchError((_) => tmp);
    }
  }

  // ---------------------------------------------------------------- helpers

  Future<Uint8List> _body(HttpRequest req, {int limit = 4 * 1024 * 1024}) async {
    final b = BytesBuilder(copy: false);
    await for (final chunk in req) {
      b.add(chunk);
      if (b.length > limit) throw const _HttpError(HttpStatus.requestEntityTooLarge, 'Too large');
    }
    return b.takeBytes();
  }

  Future<void> _json(HttpResponse res, Object data) async {
    res.headers.contentType = ContentType.json;
    res.write(jsonEncode(data));
    await res.close();
  }

  Future<void> _status(HttpResponse res, int code, String msg) async {
    res.statusCode = code;
    res.headers.contentType = ContentType.text;
    res.write(msg);
    await res.close();
  }

  Future<void> _error(HttpRequest req, Object e) async {
    try {
      final code = e is _HttpError ? e.code : HttpStatus.internalServerError;
      await _status(req.response, code, e is _HttpError ? e.message : 'Error: $e');
    } catch (_) {
      // Response already sent or connection gone.
    }
  }

  /// Two 32-bit FNV-1a hashes with different seeds: a short, file-name-safe key.
  static String _fnv(String s) {
    final bytes = utf8.encode(s);
    String one(int seed) {
      var h = seed;
      for (final c in bytes) {
        h ^= c;
        h = (h * 0x01000193) & 0xFFFFFFFF;
      }
      return h.toRadixString(16).padLeft(8, '0');
    }
    return one(0x811c9dc5) + one(0x050c5d1f);
  }
}

class _HttpError implements Exception {
  final int code;
  final String message;
  const _HttpError(this.code, this.message);
  @override
  String toString() => message;
}

/// Runs jobs one at a time, so thumbnails don't decode in parallel and exhaust memory.
class _Serial {
  Future<void> _last = Future.value();
  Future<T> run<T>(Future<T> Function() job) {
    final c = Completer<T>();
    _last = _last.then((_) async {
      try {
        c.complete(await job());
      } catch (e, s) {
        c.completeError(e, s);
      }
    });
    return c.future;
  }
}

// ---------------------------------------------------------------- thumbnails

/// A small PNG preview of a photo. For RAW files this uses the camera's
/// embedded JPEG preview, so it shows the in-camera film simulation.
Future<Uint8List?> makeThumbnail(File f, {int edge = 360}) async {
  final ext = p.extension(f.path).toLowerCase();
  final isRaw = FilmLabServer._raw.contains(ext);
  final bytes = await f.readAsBytes();
  final candidates = <Uint8List>[];
  if (!isRaw) {
    candidates.add(bytes);
  } else {
    final raf = rafPreview(bytes);
    if (raf != null) candidates.add(raf);
    candidates.addAll(embeddedJpegs(bytes));
  }
  ui.ImageDescriptor? best;
  for (final c in candidates) {
    try {
      final buf = await ui.ImmutableBuffer.fromUint8List(c);
      final d = await ui.ImageDescriptor.encoded(buf);
      if (best == null || d.width > best.width) best = d;
      if (d.width >= edge * 2) break;
    } catch (_) {
      // Not a decodable image; try the next.
    }
  }
  if (best == null) return null;
  final scale = edge / max(best.width, best.height);
  final w = max(1, (best.width * min(1.0, scale)).round());
  final h = max(1, (best.height * min(1.0, scale)).round());
  final codec = await best.instantiateCodec(targetWidth: w, targetHeight: h);
  final frame = await codec.getNextFrame();
  final data = await frame.image.toByteData(format: ui.ImageByteFormat.png);
  frame.image.dispose();
  codec.dispose();
  return data?.buffer.asUint8List();
}

/// Fujifilm RAF files start with a header pointing at a full-size JPEG preview.
Uint8List? rafPreview(Uint8List b) {
  if (b.length < 100) return null;
  if (String.fromCharCodes(b.sublist(0, 15)) != 'FUJIFILMCCD-RAW') return null;
  final bd = ByteData.sublistView(b);
  final off = bd.getUint32(84, Endian.big);
  final len = bd.getUint32(88, Endian.big);
  if (off <= 0 || len <= 0 || off + len > b.length) return null;
  return Uint8List.sublistView(b, off, off + len);
}

/// Finds JPEG streams embedded in a RAW file (largest previews first is not
/// guaranteed, so callers pick the widest that decodes).
List<Uint8List> embeddedJpegs(Uint8List b, {int maxCandidates = 8}) {
  final out = <Uint8List>[];
  for (var i = 0; i + 3 < b.length && out.length < maxCandidates; i++) {
    if (b[i] == 0xFF && b[i + 1] == 0xD8 && b[i + 2] == 0xFF) {
      final m = b[i + 3];
      if (m == 0xDB || m == 0xE0 || m == 0xE1 || m == 0xC4 || m == 0xC0) {
        // Decoders stop at the end-of-image marker, so trailing bytes are harmless.
        final end = min(b.length, i + 16 * 1024 * 1024);
        out.add(Uint8List.sublistView(b, i, end));
        i += 4096; // skip past this stream's header
      }
    }
  }
  return out;
}
