#!/usr/bin/env bash
# Gera public/models/*.bin a partir dos scripts, em paralelo.
#   build.sh [car city transito entulho] [--preview]     sem nomes, gera todos; --preview renderiza em tools/blender/preview
set -euo pipefail
cd "$(dirname "$0")"
flag="--no-preview"; list=()
for a in "$@"; do [[ "$a" == "--preview" ]] && flag="" || list+=("$a"); done
[[ ${#list[@]} -eq 0 ]] && list=(car city transito entulho)
for m in "${list[@]}"; do blender -b --factory-startup -P "$m.py" -- $flag 2>&1 | grep -E 'export\]|cut\]|Error|line [0-9]+' & done
wait
