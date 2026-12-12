#!/usr/bin/env bash
set -euo pipefail
plugin=$(node -p "require('./.claude-plugin/plugin.json').version")
market=$(node -p "require('./.claude-plugin/marketplace.json').plugins.find(p => p.name === 'progress').version")
log=$(grep -m1 -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' CHANGELOG.md | tr -d '#[] ' || true)
echo "plugin.json=$plugin marketplace.json=$market CHANGELOG=$log${1:+ tag=$1}"
[ "$plugin" = "$market" ] || { echo "plugin.json and marketplace.json versions differ" >&2; exit 1; }
[ "$plugin" = "$log" ] || { echo "latest CHANGELOG section is not $plugin" >&2; exit 1; }
[ -z "${1:-}" ] || [ "$1" = "$plugin" ] || { echo "tag $1 does not match version $plugin" >&2; exit 1; }
