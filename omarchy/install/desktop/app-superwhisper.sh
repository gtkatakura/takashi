#!/bin/bash

# Superwhisper as the dictation backend (Super+Ctrl+X, F9, hold Right Alt).
# Guarded because a full run resets its shortcuts and reloads Hyprland.
if [ "$(omarchy-default-dictation 2>/dev/null)" != "superwhisper" ] || ! command -v superwhisper &>/dev/null; then
  green_text "Installing Superwhisper dictation"
  omarchy-install-dictation-superwhisper --background
fi
