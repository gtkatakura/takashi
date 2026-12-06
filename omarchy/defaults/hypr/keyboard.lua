-- US (index 0) for code and US International (index 1) for text, toggled with Alt+Space.
-- kb_options keeps Caps Lock as the compose key. Omarchy's default is now
-- omarchy:shift_caps_compose (Caps Lock stays Caps Lock, Shift + Caps Lock composes).
hl.config({
  input = {
    kb_layout = "us,us",
    kb_variant = ",intl",
    kb_options = "compose:caps,shift:both_capslock_cancel,grp:alt_space_toggle",
  },
})

-- Omarchy binds Alt+Space to dictation when a dictation backend is installed,
-- which would also fire on every layout toggle. Dictation keeps Super+Ctrl+X, F9 and Right Alt.
if o.dictation_installed and o.dictation_installed() then
  hl.unbind("ALT + SPACE")
end
