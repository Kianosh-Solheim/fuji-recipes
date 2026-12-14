import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:fuji_recipes/services/film_lab_server.dart';

void main() {
  test('recognises photo files by extension', () {
    expect(FilmLabServer.isPhoto('DSCF0001.RAF'), isTrue);
    expect(FilmLabServer.isPhoto('IMG_1.heic'), isTrue);
    expect(FilmLabServer.isPhoto('photo.JPG'), isTrue);
    expect(FilmLabServer.isPhoto('DSCF0001.MOV'), isTrue);
    expect(FilmLabServer.isVideo('DSCF0001.MOV'), isTrue);
    expect(FilmLabServer.isVideo('DSCF0001.RAF'), isFalse);
    expect(FilmLabServer.isPhoto('notes.md'), isFalse);
  });

  test('finds the JPEG preview in a RAF header', () {
    final b = Uint8List(400);
    b.setRange(0, 15, 'FUJIFILMCCD-RAW'.codeUnits);
    final bd = ByteData.sublistView(b);
    bd.setUint32(84, 200, Endian.big);
    bd.setUint32(88, 50, Endian.big);
    b[200] = 0xFF;
    b[201] = 0xD8;
    final jpeg = rafPreview(b);
    expect(jpeg, isNotNull);
    expect(jpeg!.length, 50);
    expect(jpeg[0], 0xFF);
    expect(jpeg[1], 0xD8);
  });

  test('ignores files that are not RAF', () {
    expect(rafPreview(Uint8List(400)), isNull);
  });

  test('finds embedded JPEG streams', () {
    final b = Uint8List(20000);
    b.setAll(100, [0xFF, 0xD8, 0xFF, 0xE1]);
    b.setAll(9000, [0xFF, 0xD8, 0xFF, 0xDB]);
    final found = embeddedJpegs(b);
    expect(found.length, 2);
    expect(found[1][3], 0xDB);
  });
}
