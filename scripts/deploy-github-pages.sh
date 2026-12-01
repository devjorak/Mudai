#!/usr/bin/env bash
set -euo pipefail

# Mudai — Publish to GitHub & Trigger GitHub Pages PWA Build
# Usage:
#   chmod +x scripts/deploy-github-pages.sh
#   ./scripts/deploy-github-pages.sh https://github.com/devjorak/mudai.git

REPO_URL="${1:-https://github.com/devjorak/mudai.git}"
BRANCH="main"

echo "1/5 Installing dependencies..."
npm install --no-audit --no-fund --legacy-peer-deps

echo "2/5 Building Mudai PWA + syncing Android Studio offline assets..."
npm run build

echo "3/5 Preparing Git repository..."
if [ ! -d ".git" ]; then
  git init
fi
git checkout -B "$BRANCH"

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

echo "4/5 Committing release build..."
git add -A
if git diff --cached --quiet; then
  echo "No new changes to commit."
else
  git commit -m "Deploy Mudai PWA and standalone Android Studio build"
fi

echo "5/5 Pushing to $REPO_URL ($BRANCH)..."
git push -u origin "$BRANCH"

echo ""
echo "Done! Next step on GitHub (one-time setup):"
echo "  1. Open your repository on GitHub -> Settings -> Pages"
echo "  2. Under 'Build and deployment' -> Source, choose 'GitHub Actions'"
echo "  3. Wait ~1 minute for the 'Deploy Mudai PWA to GitHub Pages' workflow to finish."
echo "  4. Your live PWA will be online at: https://devjorak.github.io/mudai/"
