#!/usr/bin/env bash
# Atualização diária da calculadora: baixa os scripts SQL mais recentes do GitHub da Receita, monta a base,
# regenera src/dados/receita.json e, se algo mudou, roda testes, build e conferência online.
# Mesmo sem base nova, confere todo dia o cálculo contra a API online da Receita.
# Saída final (última linha): SEM_MUDANCA | ATUALIZADO <versão antiga> -> <versão nova> | ERRO <motivo>
set -euo pipefail
# fetch do Node atrás de proxy (ambiente de nuvem)
[ -n "${HTTPS_PROXY:-}${https_proxy:-}" ] && export NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git clone -q --depth 1 --filter=blob:none --sparse https://github.com/ReceitaFederal/calculadora-rtc-regime-regular "$TMP/receita"
git -C "$TMP/receita" sparse-checkout set flyway/sql >/dev/null
python3 -I scripts/montar_base.py "$TMP/receita/flyway/sql" "$TMP/calculadora-pro.db" >/dev/null
python3 -I scripts/extrair_dados.py "$TMP/calculadora-pro.db" "$TMP/novo.json" >/dev/null

ANTIGA=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["versaoBase"])' src/dados/receita.json)
NOVA=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["versaoBase"])' "$TMP/novo.json")
if cmp -s "$TMP/novo.json" src/dados/receita.json; then
  echo "Base $ANTIGA sem alteração."
  # Conferência diária: mesmo sem base nova, a Receita pode mudar o programa da calculadora.
  node scripts/conferir_online.mjs 2027-03-10 || { echo "ERRO conferência diária: o cálculo do app diverge da API online com a mesma base"; exit 1; }
  echo "SEM_MUDANCA"
  exit 0
fi

cp "$TMP/novo.json" src/dados/receita.json
[ -d node_modules ] || npm ci --silent
npm test >/dev/null 2>&1 || { echo "ERRO testes falharam com a base $NOVA"; exit 1; }
npm run build >/dev/null 2>&1 || { echo "ERRO build falhou"; exit 1; }
node scripts/conferir_online.mjs 2027-03-10 || { echo "ERRO conferência online com diferenças"; exit 1; }
echo "ATUALIZADO $ANTIGA -> $NOVA"
