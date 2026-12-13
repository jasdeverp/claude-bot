#!/bin/bash
# UZUPEŁNIANIE HISTORII: szuka w Pobranych starych wersji (claude-bot-X.Y.Z.zip albo folder claude-bot-X.Y.Z),
# których nie ma na GitHubie, i wstawia je po kolei we właściwe miejsca historii (tag + wydanie, NIE „najnowsze”).
# Najnowszej wersji nie rusza – tę wysyła wyslij-na-github.command.
TU="$(cd "$(dirname "$0")" && pwd)"
SKAD="${1:-$HOME/Downloads}"
set -e
if ! command -v gh >/dev/null 2>&1; then brew install gh; fi
if ! gh auth status >/dev/null 2>&1; then gh auth login --web --git-protocol https; fi
REPO="$(gh api user -q .login)/claude-bot"
TMP="$(mktemp -d)"
git clone -q "https://github.com/$REPO.git" "$TMP/repo"
cd "$TMP/repo"; git fetch -q --tags
git config user.name >/dev/null || git config user.name "$(gh api user -q .login)"
git config user.email >/dev/null || git config user.email "$(gh api user -q .login)@users.noreply.github.com"
NAJ="$(git tag -l 'v*' | sort -V | tail -1)"
WERSJE="$(ls -d "$SKAD"/claude-bot-[0-9]*.[0-9]*.[0-9]* 2>/dev/null | sed 's#.*/claude-bot-##; s#\.zip$##; s#/$##' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -uV)"
ZROBIONE=0
for V in $WERSJE; do
  git rev-parse -q --verify "refs/tags/v$V" >/dev/null && continue
  [ "$(printf 'v%s\n%s\n' "$V" "$NAJ" | sort -V | tail -1)" = "v$V" ] && { echo "  v$V jest nowsza niż $NAJ – to wysyła wyslij-na-github.command"; continue; }
  ZR="$TMP/zrodlo-$V"; mkdir -p "$ZR"
  if [ -d "$SKAD/claude-bot-$V" ]; then cp -R "$SKAD/claude-bot-$V/." "$ZR/"; else unzip -oq "$SKAD/claude-bot-$V.zip" -d "$TMP/zip-$V" && cp -R "$TMP/zip-$V"/*/. "$ZR/"; fi
  POPRZ="$( (git tag -l 'v*'; echo "v$V") | sort -V | grep -B1 -x "v$V" | head -1)"
  echo "→ v$V (po $POPRZ)…"
  git checkout -q --detach "$POPRZ"; git rm -rq --ignore-unmatch . && git clean -fdxq
  cp -R "$ZR/." .
  mkdir -p .github/workflows build
  cp "$TU/.github/workflows/release.yml" .github/workflows/release.yml; cp "$TU/build/wersja.js" build/wersja.js
  git add -A; git commit -qm "Claude Bot v$V"; git tag "v$V"; git push -q origin "v$V"
  echo "  ✓ v$V wysłana"; ZROBIONE=$((ZROBIONE+1))
done
cd "$TU"; rm -rf "$TMP"
echo ""; echo "✓ Uzupełniono wersji: $ZROBIONE (szukałem w: $SKAD)"
