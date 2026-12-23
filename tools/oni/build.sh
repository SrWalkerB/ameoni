#!/usr/bin/env bash
# Refaz o gorila-oni a partir das malhas do Hi3D (tools/oni/malhas).
#   build.sh [peça...]     sem nomes, refaz as 8; leva uns 5 minutos
set -euo pipefail
cd "$(dirname "$0")"
list=("$@"); [[ ${#list[@]} -eq 0 ]] && list=(cabeca tronco braco antebraco mao coxa perna junta)
for ((i = 0; i < ${#list[@]}; i += 3)); do      # três por vez: cada malha ocupa vários GB de memória
  for n in "${list[@]:i:3}"; do FIOS=10 blender -b --factory-startup --python faz.py -- oni.json "$n" 2>&1 | grep -E "FAZ|Error|line [0-9]" & done; wait
done
python3 junta.py saida ../..
