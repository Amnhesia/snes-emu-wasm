#!/usr/bin/env bash
# Copies web/ into the gh-pages branch (in a temporary worktree) and commits it.
# Then: git push origin gh-pages
set -euo pipefail
cd "$(dirname "$0")"
TMP=$(mktemp -d)
trap 'git worktree remove --force "$TMP" >/dev/null 2>&1 || true' EXIT
if git show-ref --quiet refs/heads/gh-pages; then
  git worktree add "$TMP" gh-pages
else
  git worktree add --detach "$TMP"
  git -C "$TMP" checkout --orphan gh-pages
  git -C "$TMP" rm -rfq .
fi
find "$TMP" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R web/. "$TMP/"
touch "$TMP/.nojekyll"
git -C "$TMP" add -A
git -C "$TMP" commit -qm "Publicar web/ en GitHub Pages ($(git rev-parse --short HEAD))" || echo "Sin cambios"
