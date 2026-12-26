#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ -x src-tauri/target/release/rommat-tv ]; then
  exec src-tauri/target/release/rommat-tv "$@"
fi
exec npm run tauri dev
