#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="$REPO_ROOT/tests/out/native-export-cancel-mac"
FAKE_DIR="$OUT_DIR/fake"
mkdir -p "$FAKE_DIR"

clang++ -std=c++17 -pthread \
  "$REPO_ROOT/tests/native-fake-ffmpeg.cpp" \
  -o "$FAKE_DIR/ffmpeg"

clang++ -std=c++17 -pthread \
  -I"$REPO_ROOT/native/src" \
  "$REPO_ROOT/tests/native-export-cancel.test.cpp" \
  "$REPO_ROOT/native/src/export_color_frames_mac.cpp" \
  "$REPO_ROOT/native/src/export_runner.cpp" \
  "$REPO_ROOT/native/src/export_progress.cpp" \
  "$REPO_ROOT/native/src/rgb_icc_profile.cpp" \
  "$REPO_ROOT/native/src/storage_recovery.cpp" \
  -framework CoreFoundation \
  -framework CoreGraphics \
  -framework ImageIO \
  -o "$OUT_DIR/native-export-cancel.test"

"$OUT_DIR/native-export-cancel.test" "$FAKE_DIR"
