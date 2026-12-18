#!/bin/bash
# Pubblica (o aggiorna) la demo viva di Purrse su GitHub Pages.
# Il branch gh-pages contiene alla radice il contenuto di app/ del branch main.
# Nessun file di workflow: dopo ogni riallineamento di app/ basta rilanciare
# questo script per ri-pubblicare la demo.
set -e
cd "$(dirname "$0")/.."
git fetch origin main
TREE=$(git rev-parse origin/main:app)
if git fetch origin gh-pages 2>/dev/null && git rev-parse --verify origin/gh-pages >/dev/null 2>&1; then
  NEW=$(git commit-tree "$TREE" -p origin/gh-pages -m "Demo viva: aggiorna app/ da main")
else
  NEW=$(git commit-tree "$TREE" -m "Demo viva: pubblica app/")
fi
git update-ref refs/heads/gh-pages "$NEW"
git push origin gh-pages
echo "Demo aggiornata: https://samuelenigro97-prog.github.io/purrse/"
