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

## Film Lab (photo editor)

The **Film Lab** tab develops photos to look like film. It opens Fujifilm RAF and other RAW files (DNG, CR3, NEF, ARW …), HEIC/HEIF and JPEG.

- **Film stocks:** colour negative, cinema, slide and black-and-white looks, plus the Fujifilm simulations. Your recipes appear under *Your recipes*: tapping one applies its film simulation, grain, WB shift, highlights, shadows and colour.
- **Grain** sized to the full-resolution photo, stronger in the midtones like real film.
- **Halation and bloom:** the red glow around bright lights, and a softer haze.
- **Frames:** scan edge, print border or a 35mm strip with sprocket holes.
- **Crop and straighten** with 3:2, 4:5, 1:1, 16:9 and XPan 65:24 frames.
- **1:1 zoom** to judge grain and sharpness at full size, and a draggable **before/after split**.
- **Sharpness and clarity**, **light leaks**, **dust**, and an orange **date stamp**.
- **Undo/redo**, saved looks, and edits remembered per photo. Original files are never changed.
- **Batch:** select photos in the library, paste the current look onto them, and export them all.
- **Video:** opens MOV/MP4 clips, previews the look with moving grain, and exports H.264 MP4 with the sound. Needs a device that can decode the clip (X100VI H.265 4:2:2 10-bit clips may need a computer).
- **Timeline:** join several clips and photos into one film. Drag clips to reorder, drag their edges to trim, split at the playhead, and put titles (seven open-licence fonts) on their own track. The film exports as one MP4 with all the sound mixed; on the phone it is written in pieces, so long films don't fill memory.
- **Film effects for video (all off by default):** gate weave, flicker, dirt and scratches, optical sound, 24 fps with 180° shutter blur, roll-end flash, edge falloff, colour fringing, 35mm/16mm/Super 8 formats and cinema frame shapes. F-Log and F-Log2 clips are decoded before the look.
- **LUT export:** the colour of a look as a 33-point .cube for Rec.709, F-Log or F-Log2 footage.
- **Export** at full resolution or smaller, with progress and time left (and a notification on Android). A *Fast* RAW development option is about three times quicker for RAF files. On Android exports go to the gallery album *Film Lab*; on Linux to `~/Pictures/Film Lab` (changeable).

### How it runs

The editor is a web page (`assets/editor`, WebGL) served by a small web server inside the app:

- **Android:** it opens in the app itself. Allow *All files access* when asked, since RAW files aren't in Android's photo library.
- **On your computer:** turn on *Share on Wi-Fi* in Film Lab settings (the tune icon) and open the link shown, e.g. `http://192.168.1.23:8765/?k=ab3xyz`, in Firefox. You browse the phone's photos and save exports back to the phone, or open and download files on the computer. Keep the Film Lab screen open on the phone while you work.
- **Linux app:** *Open editor* opens it in your browser.

The `k=` key in the link stops other devices on the network from browsing your photos. Sharing is off by default; when it's off the server only answers on the device itself.

RAW decoding uses [LibRaw](https://www.libraw.org/) compiled to WebAssembly ([libraw-wasm](https://github.com/ybouane/LibRaw-Wasm)), and HEIC decoding uses [libheif-js](https://github.com/catdad-experiments/libheif-js). Both are bundled in `assets/editor/vendor`.

To work on the editor without the app: `node tool/dev_server.mjs ~/Pictures` and open http://localhost:8765/.

The Android build adds INTERNET, MANAGE_EXTERNAL_STORAGE and cleartext http to the generated manifest with `tool/patch_android.sh` (run in CI after `flutter create`). If you build locally, run it once after `flutter create`.

## Camera guide

The **Camera** tab is a 3D X100VI for learning the camera:

- **Turn it around** (Back, Front, Top, Left, Right) and tap any button, dial or lever to see its name, where it is and what it does.
- **A working screen and viewfinder:** the buttons change what the simulated screen shows: the menus (IMAGE QUALITY, AF/MF, SHOOTING …), the Q menu, playback, focus check zoom, and the optical viewfinder with the electronic rangefinder corner.
- **Lessons** highlight the control to use at each step and move on when you've done it. *Show me* does the next step for you. Lessons so far: big focus point on an eye, zoom in to check focus, check focus after the shot, electronic rangefinder, face/eye detection, manual focus, the Q menu, and a tour of every control.
- **Links:** `…/guide/?k=…#erf` starts a lesson, `#focusmode` points at a control (also `#lesson=…` and `#part=…`).

The model is simplified and button positions are approximate. Menus follow the X100VI manual; parts that aren't simulated say so.

It is a web page in `assets/editor/guide` (three.js, bundled in `guide/vendor`) served by the Film Lab server at `/guide/`, so it opens inside the app on Android, in the browser from the Linux app, and on a computer over Wi-Fi when *Share on Wi-Fi* is on. To work on it without the app: `node tool/dev_server.mjs ~/Pictures` and open http://localhost:8765/guide/.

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
