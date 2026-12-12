#!/usr/bin/env bash
set -euo pipefail
out=$(awk -v v="$1" '
  $0 ~ "^## \\[" v "\\]" { on = 1; next }
  on && /^## \[/ { exit }
  on && /^\[[^]]+\]: / { exit }
  on { print }
' CHANGELOG.md | sed -e '/./,$!d')
[ -n "$out" ] || { echo "no CHANGELOG section for $1" >&2; exit 1; }
printf '%s\n' "$out"
