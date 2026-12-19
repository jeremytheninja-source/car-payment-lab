#!/usr/bin/env bash
# Publish Car Payment Lab to GitHub Pages.
#   ./deploy.sh <github-username> [repo-name]
# Uses the GitHub CLI when it's installed and signed in; otherwise plain git
# (then you flip the Pages switch once in the repo settings).
set -euo pipefail

USER_NAME="${1:?usage: ./deploy.sh <github-username> [repo-name]}"
REPO="${2:-car-payment-lab}"
BRANCH="main"
cd "$(dirname "$0")"

# 1. Repo + commit (safe to re-run)
if [ ! -d .git ]; then
  git init -q
fi
git add -A
if ! git diff --cached --quiet 2>/dev/null; then
  git commit -qm "Car Payment Lab: compare two car deals side by side"
fi
git branch -M "$BRANCH" 2>/dev/null || true

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  # 2a. Create the repo if needed, push, and switch on Pages — all via the CLI
  if ! gh repo view "$USER_NAME/$REPO" >/dev/null 2>&1; then
    gh repo create "$REPO" --public --source=. --remote=origin --push
  else
    git remote set-url origin "https://github.com/$USER_NAME/$REPO.git" 2>/dev/null || git remote add origin "https://github.com/$USER_NAME/$REPO.git"
    git push -u origin "$BRANCH"
  fi
  gh api --method POST "repos/$USER_NAME/$REPO/pages" \
    -f "source[branch]=$BRANCH" -f "source[path]=/" >/dev/null 2>&1 ||
    echo "(Pages may already be enabled — check Settings → Pages.)"
  echo
  echo "Live soon at: https://$USER_NAME.github.io/$REPO/"
  echo "(first deploy can take a minute; check the repo's Actions/Pages tab)"
else
  # 2b. No gh CLI: push with git, then enable Pages in the browser once
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "https://github.com/$USER_NAME/$REPO.git"
  else
    git remote add origin "https://github.com/$USER_NAME/$REPO.git"
  fi
  echo "Make sure an EMPTY repo named '$REPO' exists at https://github.com/new (public)."
  git push -u origin "$BRANCH"
  echo
  echo "One last click: https://github.com/$USER_NAME/$REPO/settings/pages"
  echo "  Source → Deploy from a branch → Branch: $BRANCH, folder: / (root) → Save"
  echo "  Your app will be at: https://$USER_NAME.github.io/$REPO/"
fi
