#!/bin/bash

# Skills, slash commands, agents and global instructions for coding agents (shared/defaults/agents).
# Skills are copied into ~/.agents/skills for opencode and Codex, and ~/.claude/skills for Claude Code;
# commands, agents, AGENTS.md and the opencode overlay are symlinks and update with this repo.
# Claude Code and Codex get AGENTS.md as a copy inside a marked block: re-run this script after editing it.
agents_src=~/.local/share/takashi/shared/defaults/agents
opencode_dir=~/.config/opencode

green_text "Installing agent skills"

# Both platforms install node through mise: run the skills CLI through it rather than a
# pacman nodejs, which would shadow mise's node (/usr/bin comes first on Omarchy's PATH)
skills_cli() { mise exec node -- npx -y skills "$@"; }

# bun runs the skill helpers (git-watch-commits, proof)
command -v bun &>/dev/null || mise use -g bun@latest

skill_agents=(-a opencode -a claude-code -a codex)

# Own skills: re-run this script after editing one (they are copies)
skills_cli add "$agents_src/skills" -g "${skill_agents[@]}" -s '*' -y --copy

# Third-party skills, each pinned to an upstream commit: one install per source and commit
jq -r '.skills | to_entries | group_by(.value.source + "#" + .value.ref)[]
  | "\(.[0].value.source)#\(.[0].value.ref) \(map(.key) | join(" "))"' "$agents_src/skills-lock.json" |
  while read -r source names; do
    # shellcheck disable=SC2086
    skills_cli add "$source" -g "${skill_agents[@]}" -s $names -y --copy </dev/null
  done

# Link a file this repo owns; never replace a real file or someone else's symlink
link_agent_file() {
  local src=$1 dest=$2
  mkdir -p "$(dirname "$dest")"
  if [ -e "$dest" ] && [ ! -L "$dest" ]; then
    yellow_text "Skipping $dest: a real file is already there"
  elif [ -L "$dest" ] && [[ "$(readlink "$dest")" != "$agents_src"/* ]]; then
    yellow_text "Skipping $dest: it links somewhere else ($(readlink "$dest"))"
  else
    ln -sfn "$src" "$dest"
  fi
}

green_text "Linking opencode commands, agents and global instructions"
for prompt in "$agents_src"/prompts/*.md; do link_agent_file "$prompt" "$opencode_dir/commands/$(basename "$prompt")"; done
for agent in "$agents_src"/opencode/agents/*.md; do link_agent_file "$agent" "$opencode_dir/agents/$(basename "$agent")"; done
link_agent_file "$agents_src/AGENTS.md" "$opencode_dir/AGENTS.md"
link_agent_file "$agents_src/opencode/opencode.jsonc" "$opencode_dir/opencode.jsonc"

green_text "Linking Claude Code commands"
for prompt in "$agents_src"/prompts/*.md; do link_agent_file "$prompt" "$HOME/.claude/commands/$(basename "$prompt")"; done

# Copy AGENTS.md into a marked block of a global instructions file, keeping everything around it.
# Not a symlink: `rtk init` appends to these files and would write through it into this repo.
write_agent_block() {
  local dest=$1 begin='<!-- takashi:begin -->' end='<!-- takashi:end -->' kept
  mkdir -p "$(dirname "$dest")"
  if [[ "$(readlink -f "$dest")" == "$(readlink -f "$agents_src")"/* ]]; then
    yellow_text "Skipping $dest: it links into this repo"
    return
  fi
  if [ -e "$dest" ] && [ "$(grep -cxF "$begin" "$dest")" != "$(grep -cxF "$end" "$dest")" ]; then
    yellow_text "Skipping $dest: its takashi block is missing a marker"
    return
  fi
  kept=$([ ! -e "$dest" ] || awk -v b="$begin" -v e="$end" '$0 == b {skip = 1} !skip {print} $0 == e {skip = 0}' "$dest")
  # Written in place, so a symlink to a file shared between agents stays a symlink
  { [ -z "$kept" ] || printf '%s\n\n' "$kept"; echo "$begin"; cat "$agents_src/AGENTS.md"; echo "$end"; } >"$dest"
}

green_text "Writing global instructions for Claude Code and Codex"
write_agent_block "$HOME/.claude/CLAUDE.md"
write_agent_block "$HOME/.codex/AGENTS.md"

# Codex discovers ~/.agents/skills directly. Its CLI invokes skills with $, not custom slash commands.
green_text "Codex skills installed: type \$proof or select proof from /skills"
