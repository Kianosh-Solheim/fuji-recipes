#!/usr/bin/env python3
"""Turns on core library desugaring in the generated Android build file.
flutter_local_notifications (export progress notification) needs it. Safe to run twice."""
import os
import re
import sys

gradle = next((p for p in ("android/app/build.gradle.kts", "android/app/build.gradle") if os.path.exists(p)), None)
if not gradle:
    sys.exit("No android/app/build.gradle(.kts); run flutter create first")
src = open(gradle).read()
if "desugar_jdk_libs" in src:
    print("Desugaring already enabled")
    sys.exit(0)
kts = gradle.endswith(".kts")
flag = "isCoreLibraryDesugaringEnabled = true" if kts else "coreLibraryDesugaringEnabled true"
src, n = re.subn(r"(compileOptions\s*\{)", lambda m: m.group(1) + "\n        " + flag, src, count=1)
if n == 0:
    src = re.sub(r"(android\s*\{)", lambda m: m.group(1) + "\n    compileOptions {\n        " + flag + "\n    }", src, count=1)
dep = 'coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")' if kts \
    else "coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.1.4'"
src = src.rstrip() + "\n\ndependencies {\n    " + dep + "\n}\n"
open(gradle, "w").write(src)
print(f"Desugaring enabled in {gradle}")
