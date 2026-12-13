#!/bin/bash
# Wysyła Claude Bota na Twoje konto GitHub i uruchamia budowanie aplikacji.
# Wymaga: git (jest na Macu) i gh (brew install gh). Przy pierwszym razie zaloguje Cię do GitHuba.
cd "$(dirname "$0")" || exit 1
set -e

if ! command -v gh >/dev/null 2>&1; then
  echo "→ Instaluję GitHub CLI (gh)…"
  brew install gh
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "→ Logowanie do GitHuba (otworzy się przeglądarka)…"
  gh auth login --web --git-protocol https
fi

NAZWA="${1:-claude-bot}"
# numer nada GitHub (ostatnie wydanie + rodzaj z WYDANIE.txt) – tu liczymy go tak samo, żeby nazwa się zgadzała
RODZAJ="$(grep -m1 -i '^rodzaj:' WYDANIE.txt 2>/dev/null | sed 's/.*: *//' | tr -d '\r ')"
OSTATNIA="$(git ls-remote --tags "https://github.com/$(gh api user -q .login)/$NAZWA.git" 'v*' 2>/dev/null | sed 's#.*refs/tags/v##; s#\^{}##' | sort -V | tail -1)"
IFS=. read -r A B C <<< "${OSTATNIA:-0.0.0}"
case "$RODZAJ" in
  duza|duża) A=$((A+1)); B=0; C=0 ;;
  aktualizacja) B=$((B+1)); C=0 ;;
  *) C=$((C+1)) ;;
esac
WERSJA="v$A.$B.$C"
echo "→ Ostatnie wydanie na GitHubie: v${OSTATNIA:-brak} · ${RODZAJ:-poprawka} → ${WERSJA}"

if [ ! -d .git ]; then
  git init -b main
  git add .
  git commit -m "Claude Bot ${WERSJA}"
fi

# repozytorium już jest na GitHubie (np. z poprzedniej wersji) → podłącz się do niego
if ! git remote get-url origin >/dev/null 2>&1 && gh repo view "$NAZWA" >/dev/null 2>&1; then
  echo "→ Repozytorium ${NAZWA} już istnieje – podłączam się do niego…"
  git remote add origin "$(gh repo view "$NAZWA" --json url -q .url).git"
  git add .
  git commit -m "Claude Bot ${WERSJA}" || true
  git push -f -u origin main
elif ! git remote get-url origin >/dev/null 2>&1; then
  read -r -p "Repozytorium publiczne (p) czy prywatne (r)? [p/r] " TYP
  if [ "$TYP" = "r" ]; then WID="--private"; else WID="--public"; fi
  echo "→ Tworzę repozytorium ${NAZWA} na GitHubie…"
  gh repo create "$NAZWA" $WID --source . --remote origin --push --description "Claude Bot 2 – myślący bot-gracz do Minecrafta (aplikacja na Maca)"
else
  git add .
  git commit -m "Claude Bot ${WERSJA}" || true
  git push
fi

echo "→ GitHub buduje Claude Bot ${WERSJA}…"

URL="$(gh repo view --json url -q .url)"
echo ""
echo "✓ Gotowe! Repozytorium: $URL"
echo "  Budowanie trwa ok. 5–10 minut: $URL/actions"
echo "  Potem aplikacja będzie tu: $URL/releases"
REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
echo ""
echo "  Aktualizacje-poprawki: w aplikacji Claude Bot → Aplikacja → Repozytorium wpisz: $REPO"
echo "  (wersje zbudowane przez GitHuba mają to już wpisane)"
open "$URL/actions"
