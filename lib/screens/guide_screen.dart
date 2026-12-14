import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../services/film_lab_server.dart';
import '../theme.dart';

/// Camera guide: a 3D X100VI with its buttons, menus and viewfinder, and
/// step-by-step lessons. It is a web page (assets/editor/guide) served by the
/// same small server as Film Lab: inside the app on Android, in the browser
/// on Linux, and on other computers once "Share on Wi-Fi" is on.
class GuideScreen extends StatefulWidget {
  final FilmLabServer server;
  const GuideScreen({super.key, required this.server});

  @override
  State<GuideScreen> createState() => _GuideScreenState();
}

class _GuideScreenState extends State<GuideScreen> {
  WebViewController? _web;
  List<String> _addresses = [];

  FilmLabServer get server => widget.server;

  @override
  void initState() {
    super.initState();
    if (Platform.isAndroid) {
      _web = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..setBackgroundColor(AppColors.ground)
        ..loadRequest(Uri.parse('${server.guideUrl}&app=1'));
    }
    _loadAddresses();
  }

  Future<void> _loadAddresses() async {
    final addrs = server.lanEnabled ? await server.lanAddresses() : <String>[];
    if (mounted) setState(() => _addresses = addrs);
  }

  void _copy(String text) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Link copied')));
  }

  @override
  Widget build(BuildContext context) {
    final web = _web;
    if (web != null) {
      // Android: full screen, the page has its own header.
      return SafeArea(
        bottom: false,
        child: Column(children: [
          if (server.lanEnabled && _addresses.isNotEmpty) _lanBar(_addresses.first),
          Expanded(child: WebViewWidget(controller: web)),
        ]),
      );
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Camera guide')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('The camera guide runs in your browser',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
                const SizedBox(height: 6),
                const Text(
                  'A 3D X100VI you can turn around. Tap any button or dial to see what it does, '
                  'try the menus on the simulated screen, or follow a lesson step by step.',
                  style: TextStyle(color: AppColors.muted),
                ),
                const SizedBox(height: 16),
                Wrap(spacing: 10, runSpacing: 10, children: [
                  FilledButton.icon(
                    icon: const Icon(Icons.open_in_browser),
                    label: const Text('Open guide'),
                    onPressed: () => launchUrl(Uri.parse(server.guideUrl)),
                  ),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.copy, size: 18),
                    label: const Text('Copy link'),
                    onPressed: () => _copy(server.guideUrl),
                  ),
                ]),
              ]),
            ),
          ),
          if (server.lanEnabled)
            for (final ip in _addresses)
              Card(
                child: ListTile(
                  title: const Text('On another device on the Wi-Fi'),
                  subtitle: SelectableText(server.guideLanUrl(ip),
                      style: const TextStyle(fontFamily: 'monospace')),
                  trailing: IconButton(
                    icon: const Icon(Icons.copy, size: 18),
                    tooltip: 'Copy link',
                    onPressed: () => _copy(server.guideLanUrl(ip)),
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Widget _lanBar(String ip) {
    final url = server.guideLanUrl(ip);
    return Material(
      color: AppColors.surface,
      child: InkWell(
        onTap: () => _copy(url),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(children: [
            const Icon(Icons.computer, size: 16, color: AppColors.accent),
            const SizedBox(width: 8),
            Expanded(child: Text(url, style: const TextStyle(fontFamily: 'monospace', fontSize: 13))),
            const Icon(Icons.copy, size: 14, color: AppColors.muted),
          ]),
        ),
      ),
    );
  }
}
