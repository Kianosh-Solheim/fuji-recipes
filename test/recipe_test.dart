import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:fuji_recipes/models/recipe.dart';

void main() {
  test('parses the bundled Holdovers recipe', () {
    final text = File('assets/recipes/the-holdovers.md').readAsStringSync();
    final r = Recipe.parse(text);
    expect(r.name, 'The Holdovers');
    expect(r.filmSimulation, 'Eterna');
    expect(r.settings['wb_shift_blue'], '-4');
    expect(r.settings['exposure_compensation'], '+1/3');
    expect(r.videoReady, isTrue);
    expect(r.slot, 'C1');
    expect(r.tags, ['warm', '1970s', 'faded']);
  });

  test('round-trips through Markdown', () {
    final text = File('assets/recipes/the-holdovers.md').readAsStringSync();
    final a = Recipe.parse(text);
    final b = Recipe.parse(a.toMarkdown());
    expect(b.name, a.name);
    expect(b.settings, a.settings);
    expect(b.tags, a.tags);
    expect(b.notes, a.notes);
    expect(b.videoReady, a.videoReady);
  });

  test('rejects notes without front matter', () {
    expect(() => Recipe.parse('# Just a note'), throwsFormatException);
  });

  test('slug is file-safe', () {
    expect(Recipe(name: 'The Holdovers!').slug, 'the-holdovers');
  });
}
