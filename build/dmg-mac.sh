#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
app="dist/Claude Bot-darwin-arm64/Claude Bot.app"
image="${1:-Claude-Bot-mac-arm64.dmg}"
temp_dir="$(mktemp -d "${TMPDIR:-/tmp}/claude-bot-dmg.XXXXXX")"
trap 'rm -rf "$temp_dir"' EXIT
stage="$temp_dir/stage"
mkdir "$stage"

codesign --verify --deep --strict "$app"
ditto "$app" "$stage/Claude Bot.app"
ln -s /Applications "$stage/Applications"
hdiutil makehybrid -hfs -hfs-volume-name "Claude Bot" -hfs-openfolder "$stage" -o "$temp_dir/hfs.dmg" "$stage"
hdiutil convert "$temp_dir/hfs.dmg" -ov -format UDZO -o "$image"
hdiutil verify "$image"
