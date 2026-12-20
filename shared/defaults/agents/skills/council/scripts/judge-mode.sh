#!/usr/bin/env bash
# Print the permission mode the judge runs in, as one word the seats can inherit:
#   bypass   no permission prompts at all
#   auto     an automatic reviewer approves or denies
#   default  anything else (prompts, accept-edits, plan)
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

if [ -n "${CLAUDE_CODE_SESSION_ID:-}" ]; then
  transcript=
  for f in "$HOME"/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID".jsonl; do
    [ -f "$f" ] && transcript=$f
  done
  if [ -n "$transcript" ]; then
    mode=$(grep -o '"permissionMode":"[^"]*"' "$transcript" | tail -n1 | cut -d'"' -f4 || true)
    if [ -n "$mode" ]; then
      claude_word "$mode"
      exit 0
    fi
  fi
fi

pid=$$
while [ -n "$pid" ] && [ "$pid" -gt 1 ]; do
  args=$(ps -o args= -p "$pid" 2>/dev/null || true)
  read -r exe script _ <<<"$args" || true
  name=$(basename "${exe:-x}")
  case "$name" in
    node | bun | sh | bash | python*) name=$(basename "${script:-x}") ;;
  esac
  case "$name" in
    claude)
      case " $args " in
        *" --dangerously-skip-permissions "* | *"--permission-mode bypassPermissions"* | *"--permission-mode=bypassPermissions"*) echo bypass ;;
        *"--permission-mode auto"* | *"--permission-mode=auto"*) echo auto ;;
        *) echo default ;;
      esac
      exit 0 ;;
    codex)
      case " $args " in
        *" --dangerously-bypass-approvals-and-sandbox "* | *" --yolo "*) echo bypass ;;
        *" --approve-for-me "*) echo auto ;;
        *) echo default ;;
      esac
      exit 0 ;;
    agy)
      case " $args " in
        *" --dangerously-skip-permissions "*) echo bypass ;;
        *"--mode auto"* | *"--mode=auto"*) echo auto ;;
        *) echo default ;;
      esac
      exit 0 ;;
  esac
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)
done

echo default
