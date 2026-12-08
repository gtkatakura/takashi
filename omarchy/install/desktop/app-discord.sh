#!/bin/bash

# Native Discord replaces the webapp Omarchy ships by default
if [ -f ~/.local/share/applications/Discord.desktop ]; then
  green_text "Removing Discord webapp"
  omarchy-webapp-remove Discord
fi

green_text "Installing Discord"
omarchy-pkg-add discord

green_text "Enabling PipeWire screen sharing"
echo "--enable-features=WebRTCPipeWireCapturer" >~/.config/discord-flags.conf

green_text "Disabling Discord in-app update modal"
mkdir -p ~/.config/discord
settings_file=~/.config/discord/settings.json
if [ -f "$settings_file" ]; then
  tmp=$(mktemp)
  jq '.SKIP_HOST_UPDATE = true' "$settings_file" >"$tmp" && mv "$tmp" "$settings_file"
else
  echo '{"SKIP_HOST_UPDATE": true}' >"$settings_file"
fi

green_text "Clearing stale Discord lock files"
rm -f ~/.config/discord/SingletonLock ~/.config/discord/SingletonSocket

# Guarded so Hyprland's config keeps loading if takashi is ever removed
BINDINGS_FILE="$HOME/.config/hypr/bindings.lua"
DOFILE_LINE='do local f = os.getenv("HOME") .. "/.local/share/takashi/omarchy/defaults/hypr/discord.lua"; local h = io.open(f, "r"); if h then h:close(); dofile(f) end end'
if ! grep -qF "$DOFILE_LINE" "$BINDINGS_FILE" 2>/dev/null; then
  green_text "Adding Discord mute/deafen shortcuts to Hyprland"
  printf '\n-- Discord mute/deafen shortcuts (takashi)\n%s\n' "$DOFILE_LINE" >>"$BINDINGS_FILE"
fi
