import 'dart:io';

import 'package:flutter/services.dart' show rootBundle;
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/recipe.dart';

/// Reads and writes recipes as Markdown files in one folder.
/// Point that folder at a Syncthing or Obsidian vault folder to sync it.
class RecipeStore {
  static const _prefKey = 'recipe_folder';
  static const _seedAssets = ['assets/recipes/the-holdovers.md'];

  late Directory folder;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_prefKey);
    if (saved != null && await Directory(saved).exists()) {
      folder = Directory(saved);
    } else {
      final docs = await getApplicationDocumentsDirectory();
      folder = Directory(p.join(docs.path, 'Fuji Recipes'));
      await folder.create(recursive: true);
    }
    await _seedIfEmpty();
  }

  Future<void> setFolder(String path) async {
    folder = Directory(path);
    await folder.create(recursive: true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefKey, path);
    await _seedIfEmpty();
  }

  Future<void> _seedIfEmpty() async {
    final hasMd = await folder
        .list()
        .any((e) => e is File && e.path.toLowerCase().endsWith('.md'));
    if (hasMd) return;
    for (final asset in _seedAssets) {
      final text = await rootBundle.loadString(asset);
      await File(p.join(folder.path, p.basename(asset))).writeAsString(text);
    }
  }

  /// Loads every valid recipe; files that fail to parse are skipped.
  Future<List<Recipe>> loadAll() async {
    final recipes = <Recipe>[];
    await for (final e in folder.list()) {
      if (e is! File || !e.path.toLowerCase().endsWith('.md')) continue;
      try {
        recipes.add(Recipe.parse(await e.readAsString(), filePath: e.path));
      } on FormatException {
        // Not a recipe file (e.g. another note in the vault).
      }
    }
    recipes.sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    return recipes;
  }

  Future<void> save(Recipe r) async {
    var path = r.filePath ?? p.join(folder.path, '${r.slug}.md');
    if (r.filePath == null) {
      var n = 2;
      while (await File(path).exists()) {
        path = p.join(folder.path, '${r.slug}-${n++}.md');
      }
    }
    await File(path).writeAsString(r.toMarkdown());
    r.filePath = path;
  }

  Future<void> delete(Recipe r) async {
    if (r.filePath != null) await File(r.filePath!).delete();
  }
}
