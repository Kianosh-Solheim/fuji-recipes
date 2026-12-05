import 'package:flutter/material.dart';

import 'screens/library_screen.dart';
import 'services/recipe_store.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = RecipeStore();
  await store.init();
  runApp(FujiRecipesApp(store: store));
}

class FujiRecipesApp extends StatelessWidget {
  final RecipeStore store;
  const FujiRecipesApp({super.key, required this.store});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Fuji Recipes',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: LibraryScreen(store: store),
    );
  }
}
