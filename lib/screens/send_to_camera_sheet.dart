import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../camera/fuji_camera.dart';
import '../camera/fuji_slots.dart';
import '../camera/linux_usb.dart';
import '../models/recipe.dart';
import '../theme.dart';

enum _Stage { ready, working, done, failed }

/// Sends a recipe to one of the X100VI's custom slots (C1–C7) over USB.
class SendToCameraSheet extends StatefulWidget {
  final Recipe recipe;
  const SendToCameraSheet({super.key, required this.recipe});

  static Future<void> show(BuildContext context, Recipe recipe) =>
      showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        backgroundColor: AppColors.surface,
        builder: (_) => SendToCameraSheet(recipe: recipe),
      );

  @override
  State<SendToCameraSheet> createState() => _SendToCameraSheetState();
}

class _SendToCameraSheetState extends State<SendToCameraSheet> {
  late final RecipeEncoding _enc = encodeRecipe(widget.recipe);
  late int _slot = _initialSlot();
  _Stage _stage = _Stage.ready;
  String _status = '';
  String? _error;
  TransferResult? _result;
  bool _undone = false;

  int _initialSlot() {
    final m = RegExp(r'^[cC]?([1-7])$').firstMatch(widget.recipe.slot.trim());
    return m == null ? 1 : int.parse(m.group(1)!);
  }

  /// Opens the camera, runs [job] and always closes the connection.
  Future<T> _withCamera<T>(Future<T> Function(FujiCamera cam) job) async {
    final transport = openFirstFujifilmCamera();
    try {
      final cam = await FujiCamera.open(transport);
      try {
        return await job(cam);
      } finally {
        await cam.close();
      }
    } finally {
      await transport.close();
    }
  }

  Future<void> _send() async {
    setState(() {
      _stage = _Stage.working;
      _status = 'Connecting';
      _error = null;
    });
    try {
      final support = await getApplicationSupportDirectory();
      final backupDir = Directory(p.join(support.path, 'slot-backups'));
      final r = await _withCamera((cam) => sendLookToSlot(
            camera: cam,
            slot: _slot,
            look: _enc.look!,
            backupDir: backupDir,
            onStatus: (s) => mounted ? setState(() => _status = s) : null,
          ));
      if (!mounted) return;
      setState(() {
        _result = r;
        _stage = _Stage.done;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _stage = _Stage.failed;
      });
    }
  }

  Future<void> _undo() async {
    final r = _result!;
    setState(() {
      _stage = _Stage.working;
      _status = 'Putting back the previous C${r.slot}';
    });
    try {
      await _withCamera((cam) => cam.writeSlot(r.slot, r.previous.look));
      if (!mounted) return;
      setState(() {
        _undone = true;
        _stage = _Stage.done;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e\nA backup of all slots is in ${r.backupFile.path}.';
        _stage = _Stage.failed;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Send to camera',
                  style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 4),
              const Text('Fujifilm X100VI over USB · experimental',
                  style: TextStyle(color: AppColors.muted)),
              const SizedBox(height: 16),
              ..._body(),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _body() {
    switch (_stage) {
      case _Stage.ready:
        return _ready();
      case _Stage.working:
        return [
          Row(children: [
            const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2)),
            const SizedBox(width: 12),
            Expanded(child: Text(_status)),
          ]),
          const SizedBox(height: 8),
          const Text('Keep the cable connected.',
              style: TextStyle(color: AppColors.muted)),
        ];
      case _Stage.done:
        final r = _result!;
        return [
          Text(_undone
              ? 'C${r.slot} is back to "${r.previous.name.isEmpty ? 'unnamed' : r.previous.name}".'
              : 'C${r.slot} now holds "${_enc.look!.name}". Every setting was read back and matches.'),
          const SizedBox(height: 8),
          Text('Backup of all seven slots: ${r.backupFile.path}',
              style: const TextStyle(color: AppColors.muted, fontSize: 12)),
          const SizedBox(height: 16),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            if (!_undone)
              TextButton(onPressed: _undo, child: const Text('Undo')),
            const SizedBox(width: 8),
            FilledButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Done')),
          ]),
        ];
      case _Stage.failed:
        return [
          Text(_error ?? 'Something went wrong.'),
          const SizedBox(height: 16),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            if (_result != null && !_undone)
              TextButton(onPressed: _undo, child: const Text('Undo')),
            TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Close')),
            const SizedBox(width: 8),
            FilledButton(
                onPressed: () => setState(() => _stage = _Stage.ready),
                child: const Text('Try again')),
          ]),
        ];
    }
  }

  List<Widget> _ready() {
    const muted = TextStyle(color: AppColors.muted, fontSize: 13, height: 1.4);
    return [
      if (!_enc.ok) ...[
        const Text('This recipe can\'t be sent yet:'),
        const SizedBox(height: 6),
        for (final e in _enc.errors) Text('• $e', style: muted),
        const SizedBox(height: 16),
      ] else ...[
        Row(children: [
          const Text('Custom slot'),
          const SizedBox(width: 16),
          DropdownButton<int>(
            value: _slot,
            items: [
              for (var i = 1; i <= 7; i++)
                DropdownMenuItem(value: i, child: Text('C$i')),
            ],
            onChanged: (v) => setState(() => _slot = v!),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Text('Name on camera: ${_enc.look!.name}',
                style: muted, overflow: TextOverflow.ellipsis),
          ),
        ]),
        const SizedBox(height: 8),
        if (_enc.notSent.isNotEmpty) ...[
          for (final n in _enc.notSent) Text('• Not sent: $n', style: muted),
        ],
        if (_enc.defaulted.isNotEmpty)
          Text(
              '• Not in the recipe, so set to the default: ${_enc.defaulted.join(', ')}',
              style: muted),
        const Text(
            '• Image size, quality, ISO and exposure are left as they are.',
            style: muted),
        const SizedBox(height: 16),
      ],
      const Text('Before you send',
          style: TextStyle(fontWeight: FontWeight.w600)),
      const SizedBox(height: 6),
      const Text(
        '1. On the camera: MENU > NETWORK/USB SETTING > CONNECTION MODE > '
        'USB RAW CONV./BACKUP RESTORE.\n'
        '2. Connect it to this computer with a USB-C data cable and switch it on.\n'
        '3. If the file manager mounts the camera, eject it first.',
        style: muted,
      ),
      const SizedBox(height: 8),
      const Text(
        'All seven slots are backed up before anything is written, and you can undo. '
        'This uses an unofficial protocol; Fujifilm does not support it.',
        style: muted,
      ),
      const SizedBox(height: 16),
      Row(mainAxisAlignment: MainAxisAlignment.end, children: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel')),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: _enc.ok ? _send : null,
          icon: const Icon(Icons.usb),
          label: Text('Send to C$_slot'),
        ),
      ]),
    ];
  }
}
