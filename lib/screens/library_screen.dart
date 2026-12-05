import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../models/recipe.dart';
import '../services/recipe_store.dart';
import '../theme.dart';
import 'edit_screen.dart';
import 'recipe_screen.dart';

enum Filter { all, stills, video }

class LibraryScreen extends StatefulWidget {
  final RecipeStore store;
  const LibraryScreen({super.key, required this.store});

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  List<Recipe> _recipes = [];
  String _query = '';
  Filter _filter = Filter.all;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    final list = await widget.store.loadAll();
    if (!mounted) return;
    setState(() {
      _recipes = list;
      _loading = false;
    });
  }

  List<Recipe> get _visible {
    final q = _query.toLowerCase();
    return _recipes.where((r) {
      if (_filter == Filter.video && !r.videoReady) return false;
      if (_filter == Filter.stills && r.videoReady) return false;
      if (q.isEmpty) return true;
      return r.name.toLowerCase().contains(q) ||
          r.filmSimulation.toLowerCase().contains(q) ||
          r.tags.any((t) => t.toLowerCase().contains(q));
    }).toList();
  }

  Future<void> _chooseFolder() async {
    final path = await FilePicker.platform.getDirectoryPath(
      dialogTitle: 'Choose recipe folder',
    );
    if (path == null) return;
    await widget.store.setFolder(path);
    await _reload();
  }

  Future<void> _open(Recipe r) async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => RecipeScreen(store: widget.store, recipe: r),
    ));
    _reload();
  }

  Future<void> _create() async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => EditScreen(store: widget.store, recipe: Recipe(name: '')),
    ));
    if (saved == true) _reload();
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visible;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Recipes'),
        actions: [
          IconButton(
            tooltip: 'Reload',
            icon: const Icon(Icons.refresh),
            onPressed: _reload,
          ),
          IconButton(
            tooltip: 'Choose recipe folder',
            icon: const Icon(Icons.folder_open),
            onPressed: _chooseFolder,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _create,
        icon: const Icon(Icons.add),
        label: const Text('New recipe'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _reload,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
                children: [
                  TextField(
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      hintText: 'Search recipes, film sims, tags',
                    ),
                    onChanged: (v) => setState(() => _query = v),
                  ),
                  const SizedBox(height: 12),
                  Wrap(spacing: 8, children: [
                    for (final f in Filter.values)
                      ChoiceChip(
                        label: Text(switch (f) {
                          Filter.all => 'All',
                          Filter.stills => 'Stills only',
                          Filter.video => 'Video-ready',
                        }),
                        selected: _filter == f,
                        onSelected: (_) => setState(() => _filter = f),
                      ),
                  ]),
                  const SizedBox(height: 12),
                  Text(
                    widget.store.folder.path,
                    style: const TextStyle(color: AppColors.muted, fontSize: 12),
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 8),
                  if (visible.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(32),
                      child: Center(
                        child: Text('No recipes match.',
                            style: TextStyle(color: AppColors.muted)),
                      ),
                    ),
                  for (final r in visible) _RecipeCard(recipe: r, onTap: () => _open(r)),
                ],
              ),
            ),
    );
  }
}

class _RecipeCard extends StatelessWidget {
  final Recipe recipe;
  final VoidCallback onTap;
  const _RecipeCard({required this.recipe, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            Container(
              width: 72,
              height: 72,
              alignment: Alignment.bottomLeft,
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: swatchFor(recipe.filmSimulation),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(recipe.slot,
                  style: const TextStyle(fontSize: 11, color: Color(0xFFF7E6CC))),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(recipe.name,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 2),
                  Text(
                    [recipe.filmSimulation, ...recipe.tags.take(2)]
                        .where((s) => s.isNotEmpty)
                        .join(' · '),
                    style: const TextStyle(color: AppColors.muted, fontSize: 13),
                  ),
                  const SizedBox(height: 6),
                  _Pill(recipe.videoReady ? 'Stills + video' : 'Stills'),
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  final String text;
  const _Pill(this.text);

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: AppColors.border,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(text, style: const TextStyle(fontSize: 11, color: AppColors.accent)),
      );
}
