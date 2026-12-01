#!/bin/bash
# Baut den Windows-Installer unter Linux (ohne Wine):
# 1. Renderer bündeln, 2. electron-builder --dir, 3. EXE-Symbol/Versionsinfo per resedit, 4. makensis
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
node build.mjs --minify
rm -rf dist/win-unpacked
npx electron-builder --win --x64 --dir -c.win.signAndEditExecutable=false
cp build/portable/*.bat dist/win-unpacked/
node tools/set_exe_info.cjs dist/win-unpacked/Planviewer.exe build/icon.ico "$VERSION"
MAKENSIS=$(ls -d ~/.cache/electron-builder/nsis/nsis-3*/*/linux/makensis ~/.cache/electron-builder/nsis-3*/*/linux/makensis 2>/dev/null | head -1)
NSISDIR=$(dirname "$(dirname "$MAKENSIS")")
mkdir -p dist
ROOT="$(pwd)"
(cd build && NSISDIR="$NSISDIR" "$MAKENSIS" -V2 -INPUTCHARSET UTF8 -DVERSION="$VERSION" -DSRCDIR="$ROOT/dist/win-unpacked" -DOUTFILE="$ROOT/dist/Planviewer-Setup-$VERSION.exe" planviewer.nsi)
ls -la dist/*.exe
