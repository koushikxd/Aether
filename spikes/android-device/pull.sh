#!/bin/sh
# Prints the workspace page as the app saved it on the phone.
set -eu
adb exec-out run-as com.aether.app cat "/data/user/0/com.aether.app/workspace/${1:-Typing test}.md"
