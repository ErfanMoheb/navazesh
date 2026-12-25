#!/bin/zsh
# Builds Navazesh.app.   mac/build.sh [folder for the app]
# Needs Xcode and Node. ONNX Runtime and the small models are fetched once into .cache (75 MB and 72 MB) and checked.
set -euo pipefail
ROOT=${0:A:h:h}
OUT=${1:-$ROOT/build}
CACHE=${NAVAZESH_CACHE:-$ROOT/.cache}
RELEASES=https://github.com/ErfanMoheb/navazesh/releases/download
ORT=onnxruntime-osx-arm64-1.32.0
mkdir -p "$CACHE" "$OUT"

fetch() { # url, file, sha-256
  if [[ ! -f $2 ]]; then echo "fetching ${1:t}"; curl -fL --progress-bar "$1" -o "$2.part" && mv "$2.part" "$2"; fi
  echo "$3  $2" | shasum -a 256 -c - >/dev/null || { echo "$2 is damaged, remove it and try again"; exit 1; }
}
fetch "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/$ORT.tgz" "$CACHE/$ORT.tgz" 8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043
[[ -d $CACHE/$ORT ]] || tar xzf "$CACHE/$ORT.tgz" -C "$CACHE"
fetch "$RELEASES/models-1/models.zip" "$CACHE/models-1.zip" aa5fe36f74725bc02f04d234d192cb8509016fdddd6049d74ec492bb6e3de7eb
[[ -d $CACHE/models-1 ]] || ditto -x -k "$CACHE/models-1.zip" "$CACHE/models-1"

echo "pages"
(cd "$ROOT/app" && { [[ -d node_modules ]] || npm ci --no-audit --no-fund; } && node build.mjs)
VERSION=$(node -p "require('$ROOT/app/package.json').version")

echo "engine"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
APP=$WORK/Navazesh.app; IN=$APP/Contents
mkdir -p "$IN/MacOS" "$IN/Frameworks" "$IN/Resources"
for f in ear full voice; do
  clang++ -std=c++17 -O3 -ffast-math -arch arm64 -mmacosx-version-min=15.0 -I"$CACHE/$ORT/include" -c "$ROOT/engine/$f.cpp" -o "$WORK/$f.o" &
done
wait
cp "$CACHE/$ORT/lib/libonnxruntime.dylib" "$IN/Frameworks/libonnxruntime.1.dylib"

echo "app"
swiftc -O -swift-version 5 -target arm64-apple-macos15.0 -import-objc-header "$ROOT/engine/ear.h" \
  "$ROOT"/mac/*.swift "$WORK"/{ear,full,voice}.o "$IN/Frameworks/libonnxruntime.1.dylib" -lc++ \
  -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$IN/MacOS/Navazesh"
cp -R "$ROOT/app/dist" "$IN/Resources/www"
cp -R "$CACHE/models-1/models" "$CACHE/models-1/recipes" "$IN/Resources/"
cp "$ROOT/LICENSE" "$ROOT/THIRD_PARTY.md" "$IN/Resources/"

ICONS=$WORK/icon.iconset; mkdir "$ICONS"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/mac/icon.png" --out "$ICONS/icon_${s}x$s.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$ROOT/mac/icon.png" --out "$ICONS/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$ICONS" -o "$IN/Resources/icon.icns"
sed "s/@VERSION@/$VERSION/g" "$ROOT/mac/Info.plist" > "$IN/Info.plist"
codesign --force --deep -s "${NAVAZESH_IDENTITY:--}" "$APP" 2>/dev/null

[[ -d $OUT/Navazesh.app ]] && mv "$OUT/Navazesh.app" "$WORK/before.app"
ditto "$APP" "$OUT/Navazesh.app"
echo "built $OUT/Navazesh.app, version $VERSION"
