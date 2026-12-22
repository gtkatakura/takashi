#!/bin/bash
# shellcheck source=/dev/null

# Wire ai-memory (https://aimemory.sh) into Claude Code and Codex: local service, hooks, MCP and skills.
# The binary comes from each platform's installer. Safe to run again; undo with `ai-memory uninstall --apply`.
# Run it with bash rather than source, so a failure here does not stop the rest of the setup.
set -eo pipefail

source ~/.local/share/takashi/shared/defaults/bash/utils.sh

if [ "$(uname)" = Darwin ]; then
  config="$HOME/Library/Application Support/ai-memory/config.toml"
else
  config="${XDG_DATA_HOME:-$HOME/.local/share}/ai-memory/config.toml"
fi

green_text "Setting up ai-memory for Claude Code and Codex"
ai-memory init

# Don't import the sessions already on this machine. Top-level key, so it goes above every [section];
# a value set by hand stays
if ! grep -q '^backfill_on_start' "$config"; then
  printf 'backfill_on_start = false\n%s\n' "$(cat "$config")" >"$config"
fi

# Named, because setup only detects agents that have already been opened
status=0
ai-memory setup --yes --agent claude-code --agent codex || status=$?

# Setup points Codex at a token in the environment. Use the stdio bridge Claude Code gets instead: it reads
# the token from ai-memory's own file. Setup writes its version back, so this runs every time
codex_toml=${CODEX_HOME:-$HOME/.codex}/config.toml
if [ -f "$codex_toml" ]; then
  tmp=$(mktemp)
  awk -v bin="$(command -v ai-memory)" '
    /^\[/ { in_entry = ($0 == "[mcp_servers.ai-memory]") }
    in_entry && /^url *=/ {
      sub(/^url *= */, "")
      print "command = \"" bin "\""
      print "args = [\"mcp-bridge\", \"--no-session-id\", \"--server-url\", " $0 "]"
      next
    }
    in_entry && /^bearer_token_env_var *=/ { next }
    { print }
  ' "$codex_toml" >"$tmp"
  cat "$tmp" >"$codex_toml"
  rm "$tmp"
fi

exit $status
