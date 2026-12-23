#!/bin/bash

# AUR rather than mise: `ai-memory setup` writes the binary's path into its service and the agents' hooks,
# and mise's versioned path is gone after an upgrade
green_text "Installing ai-memory"
omarchy-pkg-aur-add ai-memory-bin
bash ~/.local/share/takashi/shared/install/ai-memory.sh || yellow_text "ai-memory is not fully set up (see the error above)"
