#!/usr/bin/env bash
# Copy to .evidence/flow.sh and change the middle. Usage: bash .evidence/flow.sh before|after
# The same steps run on both sides, so the two captures can be compared.
set -euo pipefail
side="$1"
out="$(cd "$(dirname "$0")" && pwd)/$side" # absolute: the browser runs in another folder
mkdir -p "$out"
b() { agent-browser --session evidence "$@" >/dev/null; }
pause() { b wait 700; } # a person has to follow the video
trap 'agent-browser --session evidence record stop >/dev/null 2>&1 || true' EXIT

b open http://localhost:8081/signup
b storage local clear
b reload
b wait --text "Tipo de conta"

# Screens: 320 and 1280 px for the site, 390 px for the driver's app.
b set viewport 320 700
b screenshot "$out/signup-320.png"
b set viewport 1280 800
b screenshot "$out/signup-1280.png"

# Flow. Find by role and name: the router keeps the previous screen mounted, and a search by label
# can pick a hidden field of it.
b record start "$out/signup.mp4" --cursor
pause
b find role radio click --name "Sou embarcador"
pause
b find role textbox fill "evidence-$side-$RANDOM@example.com" --name "E-mail"
pause
b find role textbox fill "synthetic-Pass-2026" --name "Senha"
pause
b find role checkbox click --name "Li e aceito os termos"
pause
b find role button click --name "Criar conta"
b wait --url "**/"
b wait 2000
b screenshot "$out/loads-1280.png"
b record stop
