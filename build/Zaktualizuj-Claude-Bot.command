#!/bin/bash
# AKTUALIZATOR Claude Bota (osobny plik z GitHuba) – dla starszych instalacji, które nie umieją się same podmienić.
# Pobiera najnowszą pełną wersję, zamyka aplikację, podmienia ją (ustawienia, pamięć bota i klucze zostają),
# uruchamia ponownie i usuwa pliki tymczasowe. Od 2.8.3 aplikacja robi to sama (przycisk „Zaktualizuj”).
# Użycie: bash ~/Downloads/Zaktualizuj-Claude-Bot.command            (kanał główny)
#         bash ~/Downloads/Zaktualizuj-Claude-Bot.command jasdeverp  (wersje Jasia)
set -e
REPO="${CLAUDE_BOT_REPO:-piotrekkulik2014-byte/claude-bot}"
KANAL="${1:-}"
if [ -d "$HOME/Applications/Claude Bot.app" ] && [ ! -d "/Applications/Claude Bot.app" ]; then APP="$HOME/Applications/Claude Bot.app"; else APP="/Applications/Claude Bot.app"; fi
if [ -n "$KANAL" ]; then URL="https://github.com/$REPO/releases/download/kanal-$KANAL/Claude-Bot-mac-arm64.zip"
else URL="https://github.com/$REPO/releases/latest/download/Claude-Bot-mac-arm64.zip"; fi

TMP="$(mktemp -d /tmp/claude-bot-aktualizacja.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
echo "→ Pobieram najnowszą wersję${KANAL:+ (kanał $KANAL)}…"
curl -fL --progress-bar -o "$TMP/a.zip" "$URL"
echo "→ Rozpakowuję…"
ditto -x -k "$TMP/a.zip" "$TMP/x"
NEW="$(find "$TMP/x" -maxdepth 3 -type d -name 'Claude Bot.app' | head -1)"
[ -n "$NEW" ] || { echo "✗ W pobranej paczce nie ma aplikacji."; exit 1; }

if pgrep -x "Claude Bot" >/dev/null; then
  echo "→ Zamykam Claude Bota…"
  osascript -e 'quit app "Claude Bot"' >/dev/null 2>&1 || true
  for i in $(seq 1 50); do pgrep -x "Claude Bot" >/dev/null || break; sleep 0.2; done
  pkill -x "Claude Bot" 2>/dev/null || true
fi
echo "→ Podmieniam aplikację…"
rm -rf "$APP.stara"
[ -d "$APP" ] && mv "$APP" "$APP.stara"
if ditto "$NEW" "$APP"; then rm -rf "$APP.stara"; else rm -rf "$APP"; [ -d "$APP.stara" ] && mv "$APP.stara" "$APP"; echo "✗ Nie udało się – zostawiłem starą wersję."; exit 1; fi
xattr -cr "$APP" 2>/dev/null || true
codesign --force --deep --sign - "$APP" 2>/dev/null || true
echo "✓ Gotowe – uruchamiam Claude Bota. Kolejne aktualizacje zrobi już sama aplikacja."
open "$APP"
