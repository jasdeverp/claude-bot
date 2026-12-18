#!/bin/bash
# Instalator .dmg jak w innych aplikacjach: tło ze strzałką „przeciągnij do Aplikacji”, ikony w stałych miejscach,
# okno 660×420, ikona woluminu. Używa appdmg (bez Findera/AppleScript – działa w GitHub Actions).
# Gdyby appdmg zawiódł – prosty .dmg jak wcześniej (aplikacja + skrót do Aplikacji), żeby wydanie i tak wyszło.
set -euo pipefail

cd "$(dirname "$0")/.."
root="$PWD"
app="$root/dist/Claude Bot-darwin-arm64/Claude Bot.app"
image="${1:-Claude-Bot-mac-arm64.dmg}"
temp_dir="$(mktemp -d "${TMPDIR:-/tmp}/claude-bot-dmg.XXXXXX")"
trap 'rm -rf "$temp_dir"' EXIT

codesign --verify --deep --strict "$app"
rm -f "$image"

cat > "$temp_dir/spec.json" <<JSON
{
  "title": "Claude Bot",
  "icon": "$root/build/icon.icns",
  "background": "$root/build/dmg/background.png",
  "icon-size": 128,
  "window": { "size": { "width": 660, "height": 420 } },
  "format": "UDZO",
  "contents": [
    { "x": 175, "y": 205, "type": "file", "path": "$app" },
    { "x": 485, "y": 205, "type": "link", "path": "/Applications" }
  ]
}
JSON

if npx --yes appdmg@0.6.6 "$temp_dir/spec.json" "$image"; then
  echo "DMG z tłem gotowy: $image"
else
  echo "::warning::appdmg nie zadziałał – robię prosty DMG"
  stage="$temp_dir/stage"; mkdir "$stage"
  ditto "$app" "$stage/Claude Bot.app"
  ln -s /Applications "$stage/Applications"
  hdiutil makehybrid -hfs -hfs-volume-name "Claude Bot" -hfs-openfolder "$stage" -o "$temp_dir/hfs.dmg" "$stage"
  hdiutil convert "$temp_dir/hfs.dmg" -ov -format UDZO -o "$image"
fi
hdiutil verify "$image"
