# Fuji Recipes

Stage one of the X100VI companion app: a film simulation recipe library for Android and Linux.

Each recipe is a Markdown file with YAML front matter, so the folder works in Obsidian and syncs with Syncthing. The app ships with **The Holdovers** recipe and copies it into the recipe folder the first time it opens.

## What it does

- Lists recipes with search (name, film simulation, tags) and filters for stills-only and video-ready.
- Shows every setting, and marks the ones the camera ignores in video (grain).
- Creates, edits and deletes recipes, writing straight to the Markdown files.
- Lets you choose the recipe folder, e.g. a Syncthing or Obsidian vault folder.
- Skips Markdown files that aren't recipes, so it can share a folder with other notes.

## Set up

This source was written without a Flutter toolchain, so it hasn't been compiled yet. Expect a small fix or two on the first build.

```bash
cd fuji_recipes
flutter create --platforms=android,linux --org no.solheim .   # adds the platform folders
flutter pub get
flutter test
flutter run -d linux
```

## Flatpak (Linux)

```bash
flutter build linux --release
flatpak-builder --user --install --force-clean build-flatpak flatpak/no.solheim.FujiRecipes.yml
flatpak run no.solheim.FujiRecipes
```

The Flatpak can read and write your home folder, so a Syncthing folder there works. USB access for the camera is left out until stage four.

## Builds on GitHub

`.github/workflows/release.yml` builds everything on GitHub, so you don't need Flutter installed locally:

- Pull requests run the tests.
- Every push to `main` builds the APK and the Flatpak and publishes them as a GitHub Release, tagged `v0.1.<run number>`.
- You can also start a release by hand from the Actions tab ("Run workflow").

To install and update on Android, add `https://github.com/Kianosh-Solheim/fuji-recipes` in Obtainium.

## Android

By default recipes live in the app's private folder, which Syncthing can't reach. To use a shared folder (e.g. `Documents/Fuji Recipes`), add this to `android/app/src/main/AndroidManifest.xml` after running `flutter create`, then allow "All files access" for the app in Android settings:

```xml
<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
```

## Recipe file format

```yaml
---
name: The Holdovers
film_simulation: Eterna
dynamic_range: DR400
grain_effect: Strong
grain_size: Large
colour_chrome_effect: Strong
colour_chrome_fx_blue: Weak
white_balance: Auto
wb_shift_red: 3
wb_shift_blue: -4
highlights: -1
shadows: -1
colour: 1
sharpness: -2
clarity: -2
noise_reduction: -4
exposure_compensation: "+1/3"
video_ready: true
slot: C1
tags: [warm, 1970s, faded]
---
Free-form notes go here.
```

## Next stages

2. Import: watch the XApp folder (Android) or SD card (Linux), match each photo's film simulation to a recipe, and file it to the NAS.
3. Video grain: add matching grain to clips with FFmpeg on the PC or home server.
4. Experimental: send a recipe to a custom slot over USB.
