#!/usr/bin/env sh
# Fail if a colour literal appears in frontend CSS/TS/TSX outside tokens.css.
# Run from the repo root: sh scripts/check-tokens.sh
set -eu
hits=$(grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\(' frontend/src \
  --include='*.css' --include='*.ts' --include='*.tsx' \
  | grep -v 'frontend/src/styles/tokens.css' || true)
if [ -n "$hits" ]; then
  echo "Colour literals outside tokens.css (use a --rk-* token):"
  echo "$hits"
  exit 1
fi
echo "tokens check: ok"
