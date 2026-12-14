import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../services/film_lab_server.dart';
import '../theme.dart';

/// Film Lab: the photo editor. On Android it runs in a web view inside the app;
/// on Linux it opens in the browser. Either way, other computers on the same
/// Wi-Fi can use it too once "Share on Wi-Fi" is on.
class EditorScreen extends StatefulWidget {
  final FilmLabServer server;
  const EditorScreen({super.key, required this.server});

  @override
  State<EditorScreen> createState() => _EditorScreenState();
}

class _EditorScreenState extends State<EditorScreen> with WidgetsBindingObserver {
  WebViewController? _web;
  bool _storageOk = !Platform.isAndroid;
  List<String> _addresses = [];

  FilmLabServer get server => widget.server;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Coming back from Android settings after granting file access.
    if (state == AppLifecycleState.resumed) _refresh();
  }

  Future<void> _refresh() async {
    final ok = !Platform.isAndroid || await Permission.manageExternalStorage.isGranted;
    final addrs = server.lanEnabled ? await server.lanAddresses() : <String>[];
    if (!mounted) return;
    final becameOk = ok && !_storageOk;
    setState(() {
      _storageOk = ok;
      _addresses = addrs;
    });
    if (Platform.isAndroid && ok && (_web == null || becameOk)) _loadWebView();
  }

  void _loadWebView() {
    final c = _web ??
        (WebViewController()
          ..setJavaScriptMode(JavaScriptMode.unrestricted)
          ..setBackgroundColor(AppColors.ground));
    // The video preview plays muted without a tap.
    final platform = c.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
      // "Pick photos" in the editor's library opens the system file picker.
      platform.setOnShowFileSelector((params) async {
        final picked = await FilePicker.pickFiles(type: FileType.any);
        final uris = [
          for (final f in picked)
            if (f.path != null) Uri.file(f.path!).toString(),
        ];
        return params.mode == FileSelectorMode.openMultiple ? uris : uris.take(1).toList();
      });
    }
    c.loadRequest(Uri.parse('${server.localUrl}&app=1'));
    setState(() => _web = c);
  }

  Future<void> _askStorage() async {
    await Permission.manageExternalStorage.request();
    await _refresh();
  }

  Future<void> _choosePhotoFolder() async {
    final path = await FilePicker.getDirectoryPath(dialogTitle: 'Choose photo folder');
    if (path == null) return;
    await server.setPhotoRoot(path);
    _web?.reload();
    setState(() {});
  }

  Future<void> _chooseExportFolder() async {
    final path = await FilePicker.getDirectoryPath(dialogTitle: 'Choose export folder');
    if (path == null) return;
    await server.setExportDir(path);
    setState(() {});
  }

  Future<void> _setLan(bool on) async {
    await server.setLan(on);
    await _refresh();
    _web?.reload();
  }

  void _copy(String text) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Link copied')));
  }

  void _openSettings() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      isScrollControlled: true,
      builder: (_) => StatefulBuilder(
        builder: (context, setSheet) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
            child: _settings(() => setSheet(() {})),
          ),
        ),
      ),
    );
  }

  Widget _settings(VoidCallback rebuild) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Share on Wi-Fi'),
          subtitle: const Text('Lets a computer on the same network open the editor.'),
          value: server.lanEnabled,
          onChanged: (v) async {
            await _setLan(v);
            rebuild();
          },
        ),
        if (server.lanEnabled) ..._lanLinks(),
        const Divider(),
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.photo_library_outlined),
          title: const Text('Photo folder'),
          subtitle: Text(server.photoRoot.path),
          onTap: () async {
            await _choosePhotoFolder();
            rebuild();
          },
        ),
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.save_alt),
          title: const Text('Exports'),
          subtitle: Text(Platform.isAndroid
              ? 'Saved to the gallery, album “Film Lab”'
              : server.exportDir.path),
          onTap: Platform.isAndroid
              ? null
              : () async {
                  await _chooseExportFolder();
                  rebuild();
                },
        ),
      ],
    );
  }

  List<Widget> _lanLinks() {
    if (_addresses.isEmpty) {
      return const [
        Padding(
          padding: EdgeInsets.only(bottom: 8),
          child: Text('Not connected to a network.', style: TextStyle(color: AppColors.muted)),
        ),
      ];
    }
    return [
      const Text('On your computer, open:', style: TextStyle(color: AppColors.muted)),
      const SizedBox(height: 6),
      for (final ip in _addresses)
        Card(
          margin: const EdgeInsets.only(bottom: 6),
          child: ListTile(
            dense: true,
            title: SelectableText(server.lanUrl(ip),
                style: const TextStyle(fontFamily: 'monospace', fontSize: 15)),
            trailing: IconButton(
              icon: const Icon(Icons.copy, size: 18),
              tooltip: 'Copy link',
              onPressed: () => _copy(server.lanUrl(ip)),
            ),
          ),
        ),
      const Text(
        'Keep this screen open while you edit from the computer: Android pauses the app in the background.',
        style: TextStyle(color: AppColors.muted, fontSize: 12),
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Film Lab'),
        actions: [
          if (server.lanEnabled)
            const Padding(
              padding: EdgeInsets.only(right: 4),
              child: Icon(Icons.wifi_tethering, color: AppColors.accent, size: 20),
            ),
          IconButton(
            tooltip: 'Film Lab settings',
            icon: const Icon(Icons.tune),
            onPressed: _openSettings,
          ),
        ],
      ),
      body: Platform.isAndroid ? _androidBody() : _desktopBody(),
    );
  }

  Widget _androidBody() {
    if (!_storageOk) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.folder_open, size: 48, color: AppColors.accent),
            const SizedBox(height: 16),
            const Text('Allow access to your photos',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            const Text(
              'RAW files (.RAF, .DNG …) are not in Android\'s photo library, so the editor needs '
              '"All files access" to open them.',
              textAlign: TextAlign.center,
              style: TextStyle(color: AppColors.muted),
            ),
            const SizedBox(height: 20),
            FilledButton(onPressed: _askStorage, child: const Text('Open settings')),
          ]),
        ),
      );
    }
    final web = _web;
    if (web == null) return const Center(child: CircularProgressIndicator());
    return Column(children: [
      if (server.lanEnabled && _addresses.isNotEmpty)
        Material(
          color: AppColors.surface,
          child: InkWell(
            onTap: () => _copy(server.lanUrl(_addresses.first)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Row(children: [
                const Icon(Icons.computer, size: 16, color: AppColors.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(server.lanUrl(_addresses.first),
                      style: const TextStyle(fontFamily: 'monospace', fontSize: 13)),
                ),
                const Icon(Icons.copy, size: 14, color: AppColors.muted),
              ]),
            ),
          ),
        ),
      Expanded(child: WebViewWidget(controller: web)),
    ]);
  }

  Widget _desktopBody() {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Film Lab runs in your browser',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              const Text('Develop RAW, HEIC and JPEG files with film stocks, grain, halation and frames.',
                  style: TextStyle(color: AppColors.muted)),
              const SizedBox(height: 16),
              Wrap(spacing: 10, runSpacing: 10, children: [
                FilledButton.icon(
                  icon: const Icon(Icons.open_in_browser),
                  label: const Text('Open editor'),
                  onPressed: () => launchUrl(Uri.parse(server.localUrl)),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy, size: 18),
                  label: const Text('Copy link'),
                  onPressed: () => _copy(server.localUrl),
                ),
              ]),
            ]),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: _settings(() => setState(() {})),
          ),
        ),
      ],
    );
  }
}
