import 'package:yaml/yaml.dart';

/// One camera setting in a recipe, in the order the X100VI menu shows it.
class SettingField {
  final String key;
  final String label;
  final bool stillsOnly;
  const SettingField(this.key, this.label, {this.stillsOnly = false});
}

const List<SettingField> kSettingFields = [
  SettingField('film_simulation', 'Film simulation'),
  SettingField('dynamic_range', 'Dynamic range'),
  SettingField('grain_effect', 'Grain effect', stillsOnly: true),
  SettingField('grain_size', 'Grain size', stillsOnly: true),
  SettingField('colour_chrome_effect', 'Colour Chrome Effect'),
  SettingField('colour_chrome_fx_blue', 'Colour Chrome FX Blue'),
  SettingField('white_balance', 'White balance'),
  SettingField('wb_shift_red', 'WB shift red'),
  SettingField('wb_shift_blue', 'WB shift blue'),
  SettingField('highlights', 'Highlights'),
  SettingField('shadows', 'Shadows'),
  SettingField('colour', 'Colour'),
  SettingField('sharpness', 'Sharpness'),
  SettingField('clarity', 'Clarity'),
  SettingField('noise_reduction', 'Noise reduction'),
  SettingField('exposure_compensation', 'Exposure compensation'),
];

const List<String> kFilmSimulations = [
  'Provia', 'Velvia', 'Astia', 'Classic Chrome', 'Reala Ace', 'Pro Neg. Hi',
  'Pro Neg. Std', 'Classic Negative', 'Nostalgic Neg.', 'Eterna',
  'Eterna Bleach Bypass', 'Acros', 'Monochrome', 'Sepia',
];

class Recipe {
  String name;
  Map<String, String> settings;
  bool videoReady;
  String slot;
  List<String> tags;
  String notes;

  /// Absolute path of the Markdown file, or null if not saved yet.
  String? filePath;

  Recipe({
    required this.name,
    Map<String, String>? settings,
    this.videoReady = false,
    this.slot = '',
    List<String>? tags,
    this.notes = '',
    this.filePath,
  })  : settings = settings ?? {},
        tags = tags ?? [];

  String get filmSimulation => settings['film_simulation'] ?? '';

  /// Parses a Markdown file with YAML front matter.
  static Recipe parse(String text, {String? filePath}) {
    final match =
        RegExp(r'^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$').firstMatch(text);
    if (match == null) {
      throw const FormatException('Missing front matter');
    }
    final yaml = loadYaml(match.group(1)!);
    if (yaml is! YamlMap) throw const FormatException('Front matter is not a map');

    final settings = <String, String>{};
    for (final f in kSettingFields) {
      final v = yaml[f.key];
      if (v != null) settings[f.key] = v.toString();
    }
    final rawTags = yaml['tags'];
    return Recipe(
      name: (yaml['name'] ?? 'Untitled').toString(),
      settings: settings,
      videoReady: yaml['video_ready'] == true,
      slot: (yaml['slot'] ?? '').toString(),
      tags: rawTags is YamlList ? rawTags.map((e) => e.toString()).toList() : [],
      notes: match.group(2)!.trim(),
      filePath: filePath,
    );
  }

  /// Serialises back to Markdown with YAML front matter.
  String toMarkdown() {
    final b = StringBuffer('---\n');
    b.writeln('name: ${_yamlValue(name)}');
    for (final f in kSettingFields) {
      final v = settings[f.key];
      if (v != null && v.isNotEmpty) b.writeln('${f.key}: ${_yamlValue(v)}');
    }
    b.writeln('video_ready: $videoReady');
    if (slot.isNotEmpty) b.writeln('slot: ${_yamlValue(slot)}');
    if (tags.isNotEmpty) b.writeln('tags: [${tags.map(_yamlValue).join(', ')}]');
    b.writeln('---');
    if (notes.isNotEmpty) b.writeln(notes);
    return b.toString();
  }

  /// File name derived from the recipe name, e.g. "the-holdovers.md".
  String get slug {
    final s = name
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9æøå]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    return s.isEmpty ? 'recipe' : s;
  }

  static String _yamlValue(String v) {
    final plain = RegExp(r'^[A-Za-z0-9æøåÆØÅ][A-Za-z0-9æøåÆØÅ .\-]*$');
    final number = RegExp(r'^[+-]?\d+(\.\d+)?$');
    if (number.hasMatch(v) && !v.startsWith('+')) return v;
    if (plain.hasMatch(v) && !const {'true', 'false', 'null', 'yes', 'no'}
        .contains(v.toLowerCase())) {
      return v;
    }
    return '"${v.replaceAll(r'\', r'\\').replaceAll('"', r'\"')}"';
  }
}
