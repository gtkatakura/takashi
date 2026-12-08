-- Discord global shortcuts. Discord registers them through the portal, but Hyprland
-- only fires one bound to a key here (`hyprctl globalshortcuts` lists them).
o.bind("ALT + A", "Discord: toggle mute", hl.dsp.global("discord:discord-toggle-mute"))
o.bind("ALT + D", "Discord: toggle deafen", hl.dsp.global("discord:discord-toggle-deafen"))
