#!/usr/bin/env bash
# The permission mode this session runs in, for the seats it launches to inherit.
#
#   judge-mode.sh                    one word:
#                                      bypass   no permission prompts at all
#                                      auto     an automatic reviewer approves or denies
#                                      default  anything else (prompts, accept-edits, plan)
#   judge-mode.sh claude|codex|agy   the flags that give that agent the same mode
#                                    (nothing for codex in default: that is how it starts)
#
# Claude Code: the session transcript records the live mode, so a switch made
# with shift+tab after launch counts. Otherwise the agent's launch line decides:
# the nearest claude, codex or agy process above this shell.
set -euo pipefail

claude_word() {
  case "$1" in
    bypassPermissions) echo bypass ;;
    auto) echo auto ;;
    *) echo default ;;
  esac
}

live_mode() {
  local transcript="" f mode pid args exe script name
  if [ -n "${CLAUDE_CODE_SESSION_ID:-}" ]; then
    for f in "$HOME"/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID".jsonl; do
      [ -f "$f" ] && transcript=$f
    done
    if [ -n "$transcript" ]; then
      mode=$(grep -o '"permissionMode":"[^"]*"' "$transcript" | tail -n1 | cut -d'"' -f4 || true)
      if [ -n "$mode" ]; then
        claude_word "$mode"
        return
      fi
    fi
  fi

  pid=$$
  while [ -n "$pid" ] && [ "$pid" -gt 1 ]; do
    args=$(ps -o args= -p "$pid" 2>/dev/null || true)
    read -r exe script _ <<<"$args" || true
    name=$(basename -- "${exe:-x}")
    case "$name" in
      node | bun | sh | bash | python*) name=$(basename -- "${script:-x}") ;;
    esac
    case "$name" in
      claude)
        case " $args " in
          *" --dangerously-skip-permissions "* | *"--permission-mode bypassPermissions"* | *"--permission-mode=bypassPermissions"*) echo bypass ;;
          *"--permission-mode auto"* | *"--permission-mode=auto"*) echo auto ;;
          *) echo default ;;
        esac
        return ;;
      codex)
        case " $args " in
          *" --dangerously-bypass-approvals-and-sandbox "* | *" --yolo "*) echo bypass ;;
          *" --approve-for-me "*) echo auto ;;
          *) echo default ;;
        esac
        return ;;
      agy)
        case " $args " in
          *" --dangerously-skip-permissions "*) echo bypass ;;
          *"--mode auto"* | *"--mode=auto"*) echo auto ;;
          *) echo default ;;
        esac
        return ;;
    esac
    pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)
  done

  echo default
}

case "${1:-}" in
  "" | claude | codex | agy) ;;
  *)
    echo "judge-mode.sh: no agent \"$1\": claude, codex or agy" >&2
    exit 2 ;;
esac

mode=$(live_mode)
case "${1:-}:$mode" in
  :*) echo "$mode" ;;
  claude:bypass) echo "--permission-mode bypassPermissions" ;;
  claude:auto) echo "--permission-mode auto" ;;
  claude:default) echo "--permission-mode acceptEdits" ;;
  codex:bypass) echo "--dangerously-bypass-approvals-and-sandbox" ;;
  codex:auto) echo "--approve-for-me" ;;
  codex:default) ;;
  agy:bypass) echo "--dangerously-skip-permissions" ;;
  agy:auto) echo "--mode auto" ;;
  agy:default) echo "--mode accept-edits" ;;
esac
