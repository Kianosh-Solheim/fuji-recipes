#!/usr/bin/env python3
"""Signs release APKs with a permanent key instead of a throwaway debug key.

`flutter create` (run in CI) makes release builds use the debug key, and every
GitHub runner generates a new debug key, so each build had a different signature
and Android refused to install it as an update.

Reads the key from environment variables (GitHub secrets in CI):
  ANDROID_KEYSTORE_PATH       path to the .jks file
  ANDROID_KEYSTORE_PASSWORD   its password (also the key password)
  ANDROID_KEY_ALIAS           key alias (default: fuji)
Without them the build file is left unchanged (debug-signed). Safe to run twice.
"""
import os
import re
import sys

gradle = next((p for p in ("android/app/build.gradle.kts", "android/app/build.gradle") if os.path.exists(p)), None)
if not gradle:
    sys.exit("No android/app/build.gradle(.kts); run flutter create first")
if not os.environ.get("ANDROID_KEYSTORE_PATH"):
    print("::warning::ANDROID_KEYSTORE_PATH not set; the APK will be debug-signed and won't update an installed copy.")
    sys.exit(0)

src = open(gradle).read()
if "FUJI_RELEASE_SIGNING" in src:
    print("Signing already configured")
    sys.exit(0)

kts = gradle.endswith(".kts")
if kts:
    block = '''    // FUJI_RELEASE_SIGNING (added by tool/patch_android_signing.py)
    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "fuji"
            keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        }
    }
'''
    new_ref = 'signingConfig = signingConfigs.getByName("release")'
    pattern = r'signingConfig\s*=\s*signingConfigs\.getByName\("debug"\)'
else:
    block = '''    // FUJI_RELEASE_SIGNING (added by tool/patch_android_signing.py)
    signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS") ?: "fuji"
            keyPassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
        }
    }
'''
    new_ref = "signingConfig signingConfigs.release"
    pattern = r"signingConfig\s+signingConfigs\.debug"

if not re.search(r"^\s*buildTypes\s*\{", src, re.M):
    sys.exit("Could not find buildTypes in " + gradle)
src = re.sub(r"^(\s*buildTypes\s*\{)", lambda m: block + m.group(1), src, count=1, flags=re.M)
src, n = re.subn(pattern, new_ref, src)
if n == 0:
    sys.exit("Could not find the debug signingConfig in " + gradle)
open(gradle, "w").write(src)
print(f"Release signing configured in {gradle}")
