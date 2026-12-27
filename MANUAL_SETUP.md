# Manual setup

What the setup leaves for you, mostly signing in.

1. Brave Sync: browser settings and bookmarks
2. VSCode Settings Sync: editor preferences and extensions
3. 1Password for Git: SSH keys
   1. Tutorial: https://developer.1password.com/docs/ssh/manage-keys/
4. Git identity, which the setup leaves out because the repository is public: `git config --global user.name "<name>"` and `git config --global user.email "<email>"`
   1. Signed commits with the SSH key in 1Password: 1Password → Settings → Developer → "Configure Commit Signing" writes `gpg.format`, `user.signingkey` and `commit.gpgsign` for you
5. Git credentials: `gh auth login`
   1. gh-dash (Omarchy): `gh extension install dlvhdr/gh-dash`
6. File watcher limit, for large projects: nothing to do on Omarchy 4.6, which already sets it to 524288 (`cat /proc/sys/fs/inotify/max_user_watches`). If yours is lower: `echo 'fs.inotify.max_user_watches=524288' | sudo tee -a /etc/sysctl.conf && sudo sysctl -p`
7. Steam accounts (Omarchy): `steam-account add <name>` for each one, then log in once with "remember me" (labs is the default Flatpak Steam)
8. Figma MCP (Omarchy): `opencode mcp auth figma`, once
9. HyprMac (macOS): open it once and grant Accessibility (System Settings → Privacy & Security → Accessibility). The Hypr key is Caps Lock: leave it as "⇪ Caps Lock" in System Settings → Keyboard → Keyboard Shortcuts → Modifier Keys, on each keyboard
10. ai-memory: open Codex, run `/hooks` and trust the ai-memory hooks. Codex sessions are not recorded before that
    1. Read the notes in Obsidian (macOS): Open folder as vault, then `~/Library/Application Support/ai-memory/wiki`
    2. Share the memory with your other machines: [sharing ai-memory](docs/ai-memory-sync.md)
    3. Undo: `ai-memory uninstall --apply --mcp-url http://127.0.0.1:19374/mcp`
