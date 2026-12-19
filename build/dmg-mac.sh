#!/bin/bash
# Instalator .dmg jak w innych aplikacjach: tło ze strzałką „przeciągnij do Aplikacji”, ikony w stałych miejscach,
# okno 660×420 bez pasków, tło ostre także na ekranach Retina (TIFF z dwiema rozdzielczościami).
# 1) dmgbuild (Python) – zapisuje ustawienia okna wprost, bez Findera; 2) zapasowo appdmg; 3) zapasowo prosty .dmg.
set -euo pipefail

cd "$(dirname "$0")/.."
root="$PWD"
app="$root/dist/Craftmate-darwin-arm64/Craftmate.app"
image="${1:-Craftmate-mac-arm64.dmg}"
temp_dir="$(mktemp -d "${TMPDIR:-/tmp}/craftmate-dmg.XXXXXX")"
trap 'rm -rf "$temp_dir"' EXIT

codesign --verify --deep --strict "$app"
rm -f "$image"

# tło: zwykłe + @2x w jednym pliku TIFF – Finder sam wybiera właściwe
tlo="$temp_dir/tlo.tiff"
tiffutil -cathidpicheck "$root/build/dmg/background.png" "$root/build/dmg/background@2x.png" -out "$tlo"

gotowe=""
if python3 -m pip install --quiet --disable-pip-version-check dmgbuild==1.6.5 2>/dev/null || python3 -m pip install --quiet --break-system-packages dmgbuild==1.6.5; then
  if python3 -m dmgbuild -s "$root/build/dmg/ustawienia.py" -D app="$app" -D tlo="$tlo" -D ikona="$root/build/icon.icns" "Craftmate" "$image"; then
    gotowe="dmgbuild"
  fi
fi

if [ -z "$gotowe" ]; then
  echo "::warning::dmgbuild nie zadziałał – próbuję appdmg"
  cat > "$temp_dir/spec.json" <<JSON
{ "title": "Craftmate", "icon": "$root/build/icon.icns", "background": "$root/build/dmg/background.png", "icon-size": 128,
  "window": { "size": { "width": 660, "height": 420 } }, "format": "UDZO",
  "contents": [ { "x": 175, "y": 205, "type": "file", "path": "$app" }, { "x": 485, "y": 205, "type": "link", "path": "/Applications" } ] }
JSON
  if npx --yes appdmg@0.6.6 "$temp_dir/spec.json" "$image"; then gotowe="appdmg"; fi
fi

if [ -z "$gotowe" ]; then
  echo "::warning::appdmg też nie zadziałał – robię prosty DMG"
  stage="$temp_dir/stage"; mkdir "$stage"
  ditto "$app" "$stage/Craftmate.app"
  ln -s /Applications "$stage/Applications"
  hdiutil makehybrid -hfs -hfs-volume-name "Craftmate" -hfs-openfolder "$stage" -o "$temp_dir/hfs.dmg" "$stage"
  hdiutil convert "$temp_dir/hfs.dmg" -ov -format UDZO -o "$image"
  gotowe="prosty"
fi
# Po utworzeniu okna instalatora skompresuj cały obraz LZMA. Przy błędzie zachowaj oryginał.
if hdiutil convert "$image" -format ULMO -o "$temp_dir/compact.dmg" &&
   hdiutil verify "$temp_dir/compact.dmg" &&
   [ "$(stat -f %z "$temp_dir/compact.dmg")" -lt "$(stat -f %z "$image")" ]; then
  mv "$temp_dir/compact.dmg" "$image"
fi
hdiutil verify "$image"
echo "DMG gotowy ($gotowe): $image"
