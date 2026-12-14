#!/usr/bin/env bash
# Adds what Film Lab needs to the Android manifest that `flutter create` generates:
#  - INTERNET: the editor is served from a small web server inside the app
#  - MANAGE_EXTERNAL_STORAGE: RAW files (.RAF, .DNG …) are not in Android's photo library
#  - usesCleartextTraffic: the web view and other computers reach that server over plain http
#  - POST_NOTIFICATIONS + a foreground service: export progress in a notification, and
#    Android keeps the export running while you use another app
# Safe to run more than once.
set -euo pipefail
m=android/app/src/main/AndroidManifest.xml
[ -f "$m" ] || { echo "No $m; run flutter create first" >&2; exit 1; }
add_perm() {
  grep -q "\"$1\"" "$m" || sed -i "0,/<application/s##<uses-permission android:name=\"$1\" />\n    <application#" "$m"
}
add_perm android.permission.INTERNET
add_perm android.permission.MANAGE_EXTERNAL_STORAGE
add_perm android.permission.POST_NOTIFICATIONS
add_perm android.permission.FOREGROUND_SERVICE
add_perm android.permission.FOREGROUND_SERVICE_DATA_SYNC
grep -q 'flutterlocalnotifications.ForegroundService' "$m" || sed -i '0,\#</application>#s##    <service android:name="com.dexterous.flutterlocalnotifications.ForegroundService"\n            android:exported="false" android:stopWithTask="false"\n            android:foregroundServiceType="dataSync" />\n    </application>#' "$m"
grep -q usesCleartextTraffic "$m" || sed -i '0,/<application/s##<application android:usesCleartextTraffic="true"#' "$m"
grep -n 'uses-permission\|usesCleartextTraffic\|<service' "$m"
python3 "$(dirname "$0")/patch_android_gradle.py"
