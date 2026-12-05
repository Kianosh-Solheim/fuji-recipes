import 'package:flutter/material.dart';

class AppColors {
  static const ground = Color(0xFF141210);
  static const surface = Color(0xFF1E1B18);
  static const border = Color(0xFF2C2722);
  static const text = Color(0xFFF2EDE6);
  static const muted = Color(0xFFA89F94);
  static const accent = Color(0xFFE0A458);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.accent,
    brightness: Brightness.dark,
  ).copyWith(
    primary: AppColors.accent,
    onPrimary: const Color(0xFF1A1410),
    surface: AppColors.ground,
    onSurface: AppColors.text,
  );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: AppColors.ground,
    useMaterial3: true,
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.ground,
      foregroundColor: AppColors.text,
      elevation: 0,
    ),
    cardTheme: CardThemeData(
      color: AppColors.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: AppColors.border),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.border),
      ),
    ),
  );
}

/// Placeholder swatch colour per film simulation, used until sample photos exist.
Color swatchFor(String filmSim) {
  switch (filmSim) {
    case 'Eterna':
    case 'Eterna Bleach Bypass':
      return const Color(0xFF6B4A2E);
    case 'Classic Chrome':
    case 'Classic Negative':
    case 'Nostalgic Neg.':
      return const Color(0xFF4E5A4C);
    case 'Acros':
    case 'Monochrome':
    case 'Sepia':
      return const Color(0xFF3B3B3B);
    default:
      return const Color(0xFF3A4A5E);
  }
}
