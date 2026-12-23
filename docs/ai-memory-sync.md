# Share ai-memory between machines

What an agent did on one machine can be found by the agents on the other. Each machine keeps its own [ai-memory](https://aimemory.sh). A private git repository of yours carries the pages between them, every 10 minutes.

The setup does not turn this on, because it needs that repository.

## Turn it on

On each machine, after the takashi setup:

1. Sign in to GitHub: `gh auth login`, then `gh auth setup-git`.
2. Name the repository and the projects. Projects are written `owner-repo`, as `ai-memory list-projects` shows them:

   ```bash
   bash ~/.local/share/takashi/shared/install/ai-memory-sync.sh https://github.com/you/your-private-repo.git owner-repo
   ```

3. Open an agent once in each project. Its pages arrive in the next sync.

The first run compiles one tool, `ai-memory-wikisync`, because ai-memory publishes no build of it. On macOS that needs the Xcode command line tools, which Homebrew already asks for.

**Use a private repository.** The pages hold text from your prompts, and from the last command that failed in each session. ai-memory removes the tokens and keys it recognizes, and nothing else.

## Use it

| Command | What it does |
|---|---|
| `ai-memory-sync` | Syncs now |
| `ai-memory-sync status` | When it last worked, and the pages that need you |
| `ai-memory-sync add owner-repo` | Shares one more project from this machine. Run it on the others too |
| `bash ~/.local/share/takashi/shared/install/ai-memory-sync.sh --remove` | Turns it off here. The pages stay, on the machine and in the repository |

## What crosses

| Shared | Stays on its machine |
|---|---|
| The summary of each session | Handoffs and the inbox |
| Notes, decisions, rules, gotchas and procedures | The raw events behind each summary |
| Edits to any of them | Deletes. To remove a page everywhere, delete it on each machine and in the repository |

A session summary is a log, not a conclusion. It has the start of each prompt, how many tools ran, and up to 240 characters of the last error. What was decided is not in it: for that, ask the agent to save a decision or a note.

The page is written when the session ends and each time it is compacted. opencode and Antigravity write it after each turn. So it can reach the other machine while the session is still open.

## When two machines edit the same page

Both versions are kept. One keeps the name, the other becomes `<page>.conflict-<id>.md` beside it, on every machine, and you get a notification. Merge the text by hand. The copy is a page like any other, so it is deleted like one: on each machine and in the repository.

## When it stops

Being offline is fine: the next run catches up. Any other error shows in `ai-memory-sync status`, and you are notified once a day after 24 hours without a good sync. The log is in `journalctl --user -u ai-memory-sync` on Omarchy and in `~/Library/Logs/ai-memory-sync.log` on macOS.

The commits are made by the job, so they are not signed.
