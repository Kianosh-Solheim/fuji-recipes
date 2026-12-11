#!/usr/bin/env bash
# Adds what Film Lab needs to the Android manifest that `flutter create` generates:
#  - INTERNET: the editor is served from a small web server inside the app
#  - MANAGE_EXTERNAL_STORAGE: RAW files (.RAF, .DNG …) are not in Android's photo library
#  - usesCleartextTraffic: the web view and other computers reach that server over plain http
# Safe to run more than once.
set -euo pipefail
m=android/app/src/main/AndroidManifest.xml
[ -f "$m" ] || { echo "No $m; run flutter create first" >&2; exit 1; }
add_perm() {
  grep -q "$1" "$m" || sed -i "0,/<application/s##<uses-permission android:name=\"$1\" />\n    <application#" "$m"
}
add_perm android.permission.INTERNET
add_perm android.permission.MANAGE_EXTERNAL_STORAGE
grep -q usesCleartextTraffic "$m" || sed -i '0,/<application/s##<application android:usesCleartextTraffic="true"#' "$m"
grep -n 'uses-permission\|usesCleartextTraffic' "$m"
