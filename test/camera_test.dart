import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:fuji_recipes/camera/fuji_camera.dart';
import 'package:fuji_recipes/camera/fuji_slots.dart';
import 'package:fuji_recipes/camera/ptp.dart';
import 'package:fuji_recipes/models/recipe.dart';

import 'fake_x100vi.dart';

Recipe holdovers() =>
    Recipe.parse(File('assets/recipes/the-holdovers.md').readAsStringSync());

Future<FujiCamera> openFake(FakeX100VI cam) =>
    FujiCamera.open(cam, selectSettle: Duration.zero, writeGap: Duration.zero);

void main() {
  group('encodeRecipe', () {
    test('encodes The Holdovers', () {
      final e = encodeRecipe(holdovers());
      expect(e.errors, isEmpty);
      final v = e.look!.values;
      expect(e.look!.name, 'The Holdovers');
      expect(v[FujiProp.filmSimulation], 16); // Eterna
      expect(v[FujiProp.dynamicRange], 400);
      expect(v[FujiProp.grain], 5); // strong, large
      expect(v[FujiProp.colourChrome], 3);
      expect(v[FujiProp.colourChromeBlue], 2);
      expect(v[FujiProp.whiteBalance], 0x0002);
      expect(v[FujiProp.wbShiftRed], 3);
      expect(v[FujiProp.wbShiftBlue], 0xFFFC); // -4
      expect(v[FujiProp.highlights], 0xFFF6); // -1 x 10
      expect(v[FujiProp.shadows], 0xFFF6);
      expect(v[FujiProp.colour], 10);
      expect(v[FujiProp.sharpness], 0xFFEC); // -20
      expect(v[FujiProp.clarity], 0xFFEC);
      expect(v[FujiProp.noiseReduction], 0x8000); // -4
      expect(e.notSent.single, contains('Exposure compensation'));
    });

    test('accepts half steps, Kelvin and filter names', () {
      final e = encodeRecipe(Recipe(name: 'Test', settings: {
        'film_simulation': 'Acros + R Filter',
        'highlights': '+1.5',
        'shadows': '-0,5',
        'white_balance': '5500K',
        'colour': '2',
      }));
      expect(e.errors, isEmpty);
      final v = e.look!.values;
      expect(v[FujiProp.filmSimulation], 14);
      expect(v[FujiProp.highlights], 15);
      expect(v[FujiProp.shadows], 0xFFFB);
      expect(v[FujiProp.whiteBalance], kWbKelvin);
      expect(v[FujiProp.kelvin], 5500);
      expect(v.containsKey(FujiProp.colour), isFalse);
      expect(e.notSent.single, contains('Colour'));
    });

    test('reports values the camera cannot take', () {
      final e = encodeRecipe(Recipe(name: 'Bad', settings: {
        'film_simulation': 'Kodachrome',
        'highlights': '5',
        'noise_reduction': '-5',
        'white_balance': 'Candlelight',
      }));
      expect(e.ok, isFalse);
      expect(e.errors, hasLength(4));
    });

    test('slot names keep to 25 ASCII characters', () {
      expect(slotNameFor('Blåbær og fløte'), 'Blabaer og flote');
      expect(slotNameFor('A' * 40).length, 25);
    });
  });

  group('PtpSession', () {
    test('reassembles containers split across reads', () async {
      final cam = FakeX100VI(maxPacket: 7);
      final s = PtpSession(cam);
      await s.open();
      final info = await s.deviceInfo();
      expect(info.model, 'X100VI');
      expect(info.properties, contains(FujiProp.slotSelect));
    });

    test('recovers from a session left open', () async {
      final cam = FakeX100VI()..sessionOpen = true;
      await PtpSession(cam).open();
      expect(cam.sessionOpen, isTrue);
    });
  });

  group('FujiCamera', () {
    test('refuses other models and the wrong USB mode', () async {
      await expectLater(
          openFake(FakeX100VI(model: 'X-T5')), throwsA(isA<CameraException>()));
      await expectLater(
          openFake(FakeX100VI(rawConvMode: false)),
          throwsA(isA<CameraException>()
              .having((e) => e.message, 'message', contains('USB RAW CONV'))));
    });

    test('sends a recipe, backs up, verifies and undoes', () async {
      final fake = FakeX100VI();
      fake.names[0] = 'Old look';
      fake.slots[0][FujiProp.filmSimulation] = 11;
      fake.slots[0][FujiProp.grain] = 4;
      final before = [for (final s in fake.slots) Map.of(s)];
      final tmp = await Directory.systemTemp.createTemp('fuji');
      final cam = await openFake(fake);

      final look = encodeRecipe(holdovers()).look!;
      final r = await sendLookToSlot(
          camera: cam, slot: 1, look: look, backupDir: tmp);

      expect(fake.names[0], 'The Holdovers');
      expect(fake.slots[0][FujiProp.filmSimulation], 16);
      expect(fake.slots[0][FujiProp.wbShiftBlue], 0xFFFC);
      expect(fake.slots[0][FujiProp.imageQuality], 4, reason: 'left alone');
      for (var i = 1; i < 7; i++) {
        expect(fake.slots[i], before[i]);
      }
      expect(r.previous.name, 'Old look');
      expect(await r.backupFile.exists(), isTrue);

      // The order matters: D-Range Priority Off before DR, WB before its shift.
      final order = fake.writeLog.map((w) => w.$1).toList();
      expect(order.indexOf(FujiProp.dRangePriority),
          lessThan(order.indexOf(FujiProp.dynamicRange)));
      expect(order.indexOf(FujiProp.whiteBalance),
          lessThan(order.indexOf(FujiProp.wbShiftRed)));

      await cam.writeSlot(1, r.previous.look);
      expect(fake.names[0], 'Old look');
      expect(fake.slots[0], before[0]);
      await tmp.delete(recursive: true);
    });

    test('grain off keeps the recipe size', () async {
      final fake = FakeX100VI();
      fake.slots[2][FujiProp.grain] = 5; // strong large
      final cam = await openFake(fake);
      final e = encodeRecipe(Recipe(name: 'Clean', settings: {
        'film_simulation': 'Provia',
        'grain_effect': 'Off',
        'grain_size': 'Small',
      }));
      await cam.writeSlot(3, e.look!);
      expect(fake.slots[2][FujiProp.grain], kGrainOffSmall);
    });

    test('monochrome recipes skip colour settings', () async {
      final fake = FakeX100VI();
      final cam = await openFake(fake);
      final e = encodeRecipe(Recipe(name: 'Mono', settings: {
        'film_simulation': 'Acros',
        'colour_chrome_effect': 'Strong',
        'wb_shift_red': '2',
      }));
      await cam.writeSlot(2, e.look!);
      expect(fake.slots[1][FujiProp.filmSimulation], 12);
    });

    test('stops and says so when the camera refuses a value', () async {
      final fake = FakeX100VI()..refuseProp = FujiProp.clarity;
      final cam = await openFake(fake);
      await expectLater(
          cam.writeSlot(1, encodeRecipe(holdovers()).look!),
          throwsA(isA<CameraException>()
              .having((e) => e.message, 'message', contains('clarity'))));
    });
  });
}
