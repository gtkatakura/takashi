#!/bin/bash

# Omarchy doesn't ship Grok CLI: add it through mise like the other coding agents
green_text "Installing Grok CLI"
mise use -g grok@latest
