#!/bin/bash
# shellcheck source=/dev/null

# Share ai-memory between machines through a private git repository: sessions and notes of the projects you name,
# both ways, every 10 minutes. Not part of the main setup, because it needs a repository of yours:
#
#   bash ~/.local/share/takashi/shared/install/ai-memory-sync.sh <git url> <project>...
#
# Projects are named as in `ai-memory list-projects`: owner-repo. Safe to run again, and without arguments it
# updates the tools and keeps the repository and the projects. Undo with `--remove`: it stops the sync and keeps
# every page, here and in the repository.
set -eo pipefail

source ~/.local/share/takashi/shared/defaults/bash/utils.sh

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
bin=$HOME/.local/bin
config=${XDG_CONFIG_HOME:-$HOME/.config}/takashi/ai-memory-sync.json
state=${TAKASHI_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/takashi}/ai-memory-sync
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
agent=$HOME/Library/LaunchAgents/takashi.ai-memory-sync.plist
rust=1.99.1

if [ "${1:-}" = --remove ]; then
  if [ "$(uname)" = Darwin ]; then
    launchctl bootout "gui/$(id -u)/takashi.ai-memory-sync" 2>/dev/null || true
    rm -f "$agent"
  else
    systemctl --user disable --now ai-memory-sync.timer 2>/dev/null || true
    rm -f "$units"/ai-memory-sync.{service,timer}
    systemctl --user daemon-reload
  fi
  rm -f "$bin/ai-memory-sync" "$bin/ai-memory-wikisync"
  green_text "ai-memory-sync is off. Its clone and its settings are still in $state and $config"
  exit 0
fi

for tool in ai-memory git bun mise; do
  command -v "$tool" >/dev/null || { red_text "$tool is missing: run the takashi setup first"; exit 1; }
done
if [ $# -eq 1 ] || { [ $# -eq 0 ] && [ ! -f "$config" ]; }; then
  red_text "usage: ai-memory-sync.sh <git url> <project>..."
  exit 1
fi
if [ $# -gt 0 ] && ! GIT_TERMINAL_PROMPT=0 git ls-remote "$1" >/dev/null; then
  red_text "Cannot read $1. Sign in first: gh auth login, then gh auth setup-git"
  exit 1
fi

mkdir -p "$bin" "$state"
chmod 700 "$state"

# ai-memory publishes no build of wikisync, so it is compiled here, from the tag of the installed ai-memory.
# --no-config: only Rust is needed, and resolving every tool of the global config can take long.
# nice and -j4 leave the machine usable meanwhile
version=$(ai-memory --version | awk '{ print $2 }')
if [ ! -x "$bin/ai-memory-wikisync" ] || [ "$(cat "$state/wikisync-version" 2>/dev/null)" != "$version" ]; then
  green_text "Compiling ai-memory-wikisync $version, once per version of ai-memory"
  nice -n 19 mise --no-config exec "rust@$rust" -- cargo install --quiet --locked --force -j4 --root "$HOME/.local" \
    --git https://github.com/akitaonrails/ai-memory --tag "v$version" ai-memory-wikisync
  echo "$version" >"$state/wikisync-version"
fi

# A copy, not a link: the sync keeps working while the clone of takashi is on another branch
cp "$here/shared/defaults/ai-memory/sync.ts" "$state/sync.ts"
printf '#!/bin/sh\nexec bun "%s" "$@"\n' "$state/sync.ts" >"$bin/ai-memory-sync"
chmod +x "$bin/ai-memory-sync"

if [ $# -gt 0 ]; then
  repo=$1
  shift
  mkdir -p "$(dirname "$config")"
  [ -s "$config" ] || echo '{}' >"$config"
  tmp=$(mktemp)
  jq --arg repo "$repo" '.repo = $repo | .projects = ((.projects // []) + $ARGS.positional | unique)' "$config" --args "$@" >"$tmp"
  cat "$tmp" >"$config"
  rm "$tmp"
fi

# The timer has no shell profile. These are the folders of the real programs, not mise's shims, which would
# resolve the whole mise config on every run
dir_of() { dirname "$(command -v "$1")"; }
# `latest` and not the version in use, whose folder is gone after an upgrade
bun_dir=${MISE_DATA_DIR:-$HOME/.local/share/mise}/installs/bun/latest/bin
[ -x "$bun_dir/bun" ] || bun_dir=$(dirname "$(bun -e 'console.log(process.execPath)')")
path=$bin:$bun_dir:$(dir_of git):$(dir_of ai-memory):/usr/bin:/bin
if command -v gh >/dev/null; then path=$path:$(dir_of gh); fi

green_text "First sync"
if ! PATH=$path "$bin/ai-memory-sync"; then
  red_text "It failed, so the timer was not turned on. Fix the error above and run this again"
  exit 1
fi

if [ "$(uname)" = Darwin ]; then
  mkdir -p "$(dirname "$agent")" "$HOME/Library/Logs"
  cat >"$agent" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>takashi.ai-memory-sync</string>
  <key>ProgramArguments</key><array><string>$bin/ai-memory-sync</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$path</string></dict>
  <key>StartInterval</key><integer>600</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/ai-memory-sync.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/ai-memory-sync.log</string>
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)/takashi.ai-memory-sync" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$agent"
else
  mkdir -p "$units"
  cat >"$units/ai-memory-sync.service" <<EOF
[Unit]
Description=Share ai-memory with the other machines
After=ai-memory.service

[Service]
Type=oneshot
Environment="PATH=$path"
ExecStart="$bin/ai-memory-sync"
Nice=10
TimeoutStartSec=10min
EOF
  cat >"$units/ai-memory-sync.timer" <<EOF
[Unit]
Description=Share ai-memory every 10 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=10min

[Install]
WantedBy=timers.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --quiet --now ai-memory-sync.timer
fi

green_text "ai-memory-sync runs every 10 minutes. See how it is going: ai-memory-sync status"
