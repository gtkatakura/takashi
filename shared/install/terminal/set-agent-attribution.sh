#!/bin/bash

# Stop coding agent CLIs from adding co-author trailers / "Generated with" lines to commits and PRs.
# CLIs may only be installed later: each one picks these settings up on its first run.
(
  set -euo pipefail

  set_json() {
    local file=$1 filter=$2 tmp
    mkdir -p "$(dirname "$file")"
    [ -s "$file" ] || echo '{}' >"$file"
    tmp=$(mktemp)
    jq "$filter" "$file" >"$tmp" && mv "$tmp" "$file"
  }

  # Claude Code (empty strings hide the commit and PR attribution)
  set_json "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json" '.attribution.commit = "" | .attribution.pr = ""'

  # Cursor CLI
  set_json "$HOME/.cursor/cli-config.json" '.attribution.attributeCommitsToAgent = false | .attribution.attributePRsToAgent = false'
)
