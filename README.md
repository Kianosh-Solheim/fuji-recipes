# Fuji Recipes

Stage one of the X100VI companion app: a film simulation recipe library for Android and Linux.

Each recipe is a Markdown file with YAML front matter, so the folder works in Obsidian and syncs with Syncthing. The app ships with **The Holdovers** recipe and copies it into the recipe folder the first time it opens.

## What it does

- Lists recipes with search (name, film simulation, tags) and filters for stills-only and video-ready.
- Shows every setting, and marks the ones the camera ignores in video (grain).
- Creates, edits and deletes recipes, writing straight to the Markdown files.
- Lets you choose the recipe folder, e.g. a Syncthing or Obsidian vault folder.
- Skips Markdown files that aren't recipes, so it can share a folder with other notes.
- Sends a recipe to a custom slot (C1–C7) on the X100VI over USB (Linux, experimental). See below.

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

The Flatpak can read and write your home folder, so a Syncthing folder there works. It also has USB device access, for sending recipes to the camera.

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

## Send a recipe to the camera (Linux, experimental)

Open a recipe and press the USB button. The app writes the recipe into the custom slot you pick (C1–C7), with the recipe name as the slot name.

One-time setup, so your user can open the camera without `sudo`:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="04cb", MODE="0660", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-fujifilm.rules
sudo udevadm control --reload && sudo udevadm trigger
```

Each time:

1. On the camera: **MENU > NETWORK/USB SETTING > CONNECTION MODE > USB RAW CONV./BACKUP RESTORE**.
2. Connect a USB-C data cable and switch the camera on. If the file manager mounts it, eject it.
3. Press **Send to C*n***.

What it does:

- Backs up all seven slots to the app's data folder before writing (the path is shown after each send).
- Writes film simulation, dynamic range, grain, Colour Chrome, Colour Chrome FX Blue, white balance (including Kelvin) and its shift, highlights, shadows, colour, sharpness, noise reduction and clarity. D-Range Priority and Smooth Skin are set to Off.
- Reads every value back, checks that the other six slots did not change, and offers **Undo**.
- Leaves image size and quality alone. ISO and exposure compensation aren't stored in custom slots, so set those on the dials.
- Only talks to an X100VI. Other bodies are refused until they have been tested.

Wireless isn't possible yet: over Wi-Fi the camera only offers photo browsing, and over Bluetooth the only known route is uploading a whole edited settings file, which open-source projects still mark as experimental. USB is the reliable path.

The protocol comes from open-source work by people who mapped it on their own X100VIs: [x100vi-skill](https://github.com/volodymyrsmirnov/x100vi-skill) and [FujiKit](https://github.com/maam00/fujikit) (both MIT). This is unofficial and not supported by Fujifilm.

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
4. ~~Experimental: send a recipe to a custom slot over USB.~~ Done on Linux; Android next.
