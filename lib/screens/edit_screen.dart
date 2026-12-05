import 'package:flutter/material.dart';

import '../models/recipe.dart';
import '../services/recipe_store.dart';

class EditScreen extends StatefulWidget {
  final RecipeStore store;
  final Recipe recipe;
  const EditScreen({super.key, required this.store, required this.recipe});

  @override
  State<EditScreen> createState() => _EditScreenState();
}

class _EditScreenState extends State<EditScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _slot;
  late final TextEditingController _tags;
  late final TextEditingController _notes;
  late final Map<String, TextEditingController> _fields;
  late String _filmSim;
  late bool _videoReady;

  @override
  void initState() {
    super.initState();
    final r = widget.recipe;
    _name = TextEditingController(text: r.name);
    _slot = TextEditingController(text: r.slot);
    _tags = TextEditingController(text: r.tags.join(', '));
    _notes = TextEditingController(text: r.notes);
    _fields = {
      for (final f in kSettingFields)
        if (f.key != 'film_simulation')
          f.key: TextEditingController(text: r.settings[f.key] ?? ''),
    };
    _filmSim = kFilmSimulations.contains(r.filmSimulation)
        ? r.filmSimulation
        : kFilmSimulations.first;
    _videoReady = r.videoReady;
  }

  @override
  void dispose() {
    for (final c in [_name, _slot, _tags, _notes, ..._fields.values]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final r = widget.recipe
      ..name = _name.text.trim()
      ..slot = _slot.text.trim()
      ..videoReady = _videoReady
      ..notes = _notes.text.trim()
      ..tags = _tags.text
          .split(',')
          .map((t) => t.trim())
          .where((t) => t.isNotEmpty)
          .toList()
      ..settings = {
        'film_simulation': _filmSim,
        for (final e in _fields.entries)
          if (e.value.text.trim().isNotEmpty) e.key: e.value.text.trim(),
      };
    await widget.store.save(r);
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.recipe.filePath == null ? 'New recipe' : 'Edit recipe'),
        actions: [TextButton(onPressed: _save, child: const Text('Save'))],
      ),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _name,
              decoration: const InputDecoration(labelText: 'Name'),
              validator: (v) => (v ?? '').trim().isEmpty ? 'Give it a name' : null,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _filmSim,
              decoration: const InputDecoration(labelText: 'Film simulation'),
              items: [
                for (final s in kFilmSimulations)
                  DropdownMenuItem(value: s, child: Text(s)),
              ],
              onChanged: (v) => setState(() => _filmSim = v!),
            ),
            const SizedBox(height: 12),
            for (final f in kSettingFields.where((f) => f.key != 'film_simulation'))
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: TextFormField(
                  controller: _fields[f.key],
                  decoration: InputDecoration(
                    labelText: f.label,
                    helperText: f.stillsOnly ? 'Stills only' : null,
                  ),
                ),
              ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Use for video too'),
              value: _videoReady,
              onChanged: (v) => setState(() => _videoReady = v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _slot,
              decoration: const InputDecoration(labelText: 'Custom slot (e.g. C1)'),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _tags,
              decoration: const InputDecoration(labelText: 'Tags, comma separated'),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _notes,
              minLines: 3,
              maxLines: 8,
              decoration: const InputDecoration(labelText: 'Notes'),
            ),
          ],
        ),
      ),
    );
  }
}
