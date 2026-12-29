#!/bin/bash

# liquidctl is optional for CoolerControl, and adds support for liquid coolers
green_text "Installing CoolerControl"
omarchy-pkg-add coolercontrol liquidctl

# The daemon applies the saved speeds at boot. It leaves every fan and pump alone until one is set in the app
blue_text "Enabling the CoolerControl daemon"
sudo systemctl enable --now coolercontrold
