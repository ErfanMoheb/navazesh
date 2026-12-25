#!/bin/zsh
# For the maintainer: builds the app, signs the archive and puts both on the releases page.   NAVAZESH_KEY=key.pem mac/release.sh notes.md
# The version is the one in app/package.json. The app only opens an archive that was signed with this key (mac/Update.swift knows the other half).
set -euo pipefail
ROOT=${0:A:h:h}
NOTES=${1:?a file with the notes for this version}
KEY=${NAVAZESH_KEY:?the private key, never in this repository}
VERSION=$(node -p "require('$ROOT/app/package.json').version")
[[ -z $(git -C "$ROOT" status --porcelain) ]] || { echo "commit first"; exit 1; }

"$ROOT/mac/build.sh"
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
ditto -c -k --keepParent --norsrc "$ROOT/build/Navazesh.app" "$OUT/Navazesh.zip"
openssl dgst -sha256 -sign "$KEY" -out "$OUT/Navazesh.zip.sig" "$OUT/Navazesh.zip"
git -C "$ROOT" push
gh release create "v$VERSION" "$OUT/Navazesh.zip" "$OUT/Navazesh.zip.sig" --repo ErfanMoheb/navazesh --title "Navazesh $VERSION" --notes-file "$NOTES" --latest
