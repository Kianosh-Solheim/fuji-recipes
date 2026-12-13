import 'dart:io';

import 'package:flutter/material.dart';
import 'package:gal/gal.dart';
import 'package:permission_handler/permission_handler.dart';

import 'screens/editor_screen.dart';
import 'screens/guide_screen.dart';
import 'screens/library_screen.dart';
import 'services/export_notifier.dart';
import 'services/film_lab_server.dart';
import 'services/recipe_store.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = RecipeStore();
  await store.init();
  final notifier = ExportNotifier();
  await notifier.init();
  final server = FilmLabServer(
    store,
    saveToGallery: Platform.isAndroid ? _saveToGallery : null,
    hasStorageAccess: Platform.isAndroid ? () => Permission.manageExternalStorage.isGranted : null,
    onProgress: notifier.update,
  );
  await server.init();
  try {
    await server.start();
  } catch (e) {
    debugPrint('Film Lab server did not start: $e');
  }
  runApp(FujiRecipesApp(store: store, server: server, notifier: notifier));
}

Future<String> _saveToGallery(File file) async {
  if (!await Gal.hasAccess(toAlbum: true)) await Gal.requestAccess(toAlbum: true);
  if (FilmLabServer.isVideo(file.path)) {
    await Gal.putVideo(file.path, album: 'Film Lab');
  } else {
    await Gal.putImage(file.path, album: 'Film Lab');
  }
  return 'the gallery (album Film Lab)';
}

class FujiRecipesApp extends StatelessWidget {
  final RecipeStore store;
  final FilmLabServer server;
  final ExportNotifier notifier;
  const FujiRecipesApp({super.key, required this.store, required this.server, required this.notifier});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Fuji Recipes',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: HomeShell(store: store, server: server, notifier: notifier),
    );
  }
}

/// Three sections: the recipe library, the Film Lab editor and the camera guide.
class HomeShell extends StatefulWidget {
  final RecipeStore store;
  final FilmLabServer server;
  final ExportNotifier notifier;
  const HomeShell({super.key, required this.store, required this.server, required this.notifier});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  bool _editorOpened = false;
  bool _guideOpened = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(index: _index, children: [
        LibraryScreen(store: widget.store),
        // Built on first visit, then kept alive so the editor keeps its photo.
        _editorOpened ? EditorScreen(server: widget.server) : const SizedBox.shrink(),
        // Also built on first visit, so the 3D view only loads when wanted.
        _guideOpened ? GuideScreen(server: widget.server) : const SizedBox.shrink(),
      ]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        backgroundColor: AppColors.surface,
        height: 64,
        onDestinationSelected: (i) => setState(() {
          _index = i;
          if (i == 1 && !_editorOpened) {
            _editorOpened = true;
            // Asked here, where it makes sense: exports report progress in a notification.
            widget.notifier.requestPermission();
          }
          if (i == 2) _guideOpened = true;
        }),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.menu_book_outlined), label: 'Recipes'),
          NavigationDestination(icon: Icon(Icons.camera_roll_outlined), label: 'Film Lab'),
          NavigationDestination(icon: Icon(Icons.photo_camera_outlined), label: 'Camera'),
        ],
      ),
    );
  }
}
