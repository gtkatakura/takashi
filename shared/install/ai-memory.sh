#!/bin/bash
# shellcheck source=/dev/null

# Wire ai-memory (https://aimemory.sh) into Claude Code, Codex, opencode and Antigravity: local service, hooks, MCP and skills.
# The binary comes from each platform's installer. Safe to run again; undo with
# `ai-memory uninstall --apply --mcp-url http://127.0.0.1:19374/mcp`, which keeps the recorded data.
# Run it with bash rather than source, so a failure here does not stop the rest of the setup.
set -eo pipefail

source ~/.local/share/takashi/shared/defaults/bash/utils.sh

if [ "$(uname)" = Darwin ]; then
  config="$HOME/Library/Application Support/ai-memory/config.toml"
else
  config="${XDG_DATA_HOME:-$HOME/.local/share}/ai-memory/config.toml"
fi

green_text "Setting up ai-memory for Claude Code, Codex, opencode and Antigravity"
ai-memory init

# Don't import the sessions already on this machine. Top-level key, so it goes above every [section];
# a value set by hand stays
if ! grep -q '^backfill_on_start' "$config"; then
  printf 'backfill_on_start = false\n%s\n' "$(cat "$config")" >"$config"
fi

# opencode 2 runs its own service on ai-memory's default port, and fails to start when the port is taken.
# The new one is below the range Linux and macOS give to outgoing connections; a port set by hand stays
if grep -q '^bind = "127\.0\.0\.1:49374"$' "$config"; then
  tmp=$(mktemp)
  sed 's/^bind = "127\.0\.0\.1:49374"$/bind = "127.0.0.1:19374"/' "$config" >"$tmp"
  cat "$tmp" >"$config"
  rm "$tmp"
  # Setup leaves an earlier install on the old port: unwire it first. The recorded data stays
  ai-memory uninstall --apply --yes
fi

# Named, because setup only detects agents that have already been opened
status=0
ai-memory setup --yes --agent claude-code --agent codex --agent open-code --agent antigravity-cli || status=$?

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

# On a machine that shares its memory, keep that part at the version of ai-memory just installed
if [ -f "${XDG_CONFIG_HOME:-$HOME/.config}/takashi/ai-memory-sync.json" ]; then
  bash ~/.local/share/takashi/shared/install/ai-memory-sync.sh || yellow_text "The memory sync was not updated (see the error above)"
fi

exit $status
