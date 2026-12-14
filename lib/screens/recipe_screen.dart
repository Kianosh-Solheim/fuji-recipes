import 'dart:io';

import 'package:flutter/material.dart';

import '../models/recipe.dart';
import '../services/recipe_store.dart';
import '../theme.dart';
import 'edit_screen.dart';
import 'send_to_camera_sheet.dart';

class RecipeScreen extends StatefulWidget {
  final RecipeStore store;
  final Recipe recipe;
  const RecipeScreen({super.key, required this.store, required this.recipe});

  @override
  State<RecipeScreen> createState() => _RecipeScreenState();
}

class _RecipeScreenState extends State<RecipeScreen> {
  Recipe get r => widget.recipe;

  Future<void> _edit() async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => EditScreen(store: widget.store, recipe: r),
    ));
    if (saved == true) setState(() {});
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Delete ${r.name}?'),
        content: const Text('This removes the Markdown file from the recipe folder.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok != true) return;
    await widget.store.delete(r);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final rows = kSettingFields.where((f) => (r.settings[f.key] ?? '').isNotEmpty);
    final hasStillsOnly =
        r.videoReady && rows.any((f) => f.stillsOnly);
    return Scaffold(
      appBar: AppBar(
        title: Text(r.name),
        actions: [
          if (Platform.isLinux)
            IconButton(
              tooltip: 'Send to camera',
              icon: const Icon(Icons.usb),
              onPressed: () => SendToCameraSheet.show(context, r),
            ),
          IconButton(tooltip: 'Edit', icon: const Icon(Icons.edit_outlined), onPressed: _edit),
          IconButton(tooltip: 'Delete', icon: const Icon(Icons.delete_outline), onPressed: _delete),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            height: 160,
            decoration: BoxDecoration(
              color: swatchFor(r.filmSimulation),
              borderRadius: BorderRadius.circular(16),
            ),
            alignment: Alignment.bottomLeft,
            padding: const EdgeInsets.all(14),
            child: Text(
              [r.filmSimulation, if (r.slot.isNotEmpty) 'Slot ${r.slot}'].join(' · '),
              style: const TextStyle(color: Color(0xFFF7E6CC)),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              child: Column(children: [
                for (final f in rows)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(children: [
                      Expanded(
                        child: Text(f.label + (f.stillsOnly && r.videoReady ? ' *' : ''),
                            style: const TextStyle(color: AppColors.muted)),
                      ),
                      Text(_display(f.key, r.settings[f.key]!),
                          style: const TextStyle(fontFamily: 'monospace')),
                    ]),
                  ),
              ]),
            ),
          ),
          if (hasStillsOnly) ...[
            const SizedBox(height: 12),
            const Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(Icons.videocam_outlined, size: 18, color: AppColors.accent),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  '* Stills only. In video the camera ignores this, so grain is added on import.',
                  style: TextStyle(color: AppColors.muted, fontSize: 13),
                ),
              ),
            ]),
          ],
          if (r.notes.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text(r.notes, style: const TextStyle(height: 1.5)),
          ],
          if (r.tags.isNotEmpty) ...[
            const SizedBox(height: 16),
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final t in r.tags) Chip(label: Text(t)),
            ]),
          ],
        ],
      ),
    );
  }

  static String _display(String key, String v) {
    final n = int.tryParse(v);
    if (n != null && n > 0 && key != 'dynamic_range') return '+$n';
    return v;
  }
}
