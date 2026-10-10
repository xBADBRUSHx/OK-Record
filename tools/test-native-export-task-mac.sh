#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HYBRID_SDK="${UXP_HYBRID_SDK:-}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --hybrid-sdk)
      HYBRID_SDK="${2:-}"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done
if [[ -z "$HYBRID_SDK" ]]; then
  echo "UXP Hybrid SDK path is required. Pass --hybrid-sdk or set UXP_HYBRID_SDK." >&2
  exit 1
fi
OUT_DIR="$REPO_ROOT/tests/out/native-export-task-mac"
mkdir -p "$OUT_DIR"

clang++ -std=c++17 -pthread \
  -I"$REPO_ROOT/native/src" \
  -I"$HYBRID_SDK/src/utilities" \
  "$REPO_ROOT/tests/native-export-task.test.cpp" \
  "$REPO_ROOT/native/src/export_task.cpp" \
  "$HYBRID_SDK/src/utilities/UxpAddon.cpp" \
  -o "$OUT_DIR/native-export-task.test"

"$OUT_DIR/native-export-task.test"
