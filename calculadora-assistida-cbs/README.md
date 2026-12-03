# Calculadora assistida CBS/IBS

App de página única (abre direto no navegador) que:

1. **Identifica** o cClassTrib de um material (NCM) ou serviço (item LC 116 e/ou NBS), mostrando o texto do anexo da LC 214/2025 para confirmar o enquadramento.
2. **Calcula** CBS, IBS estadual e IBS municipal com as mesmas fórmulas (tabela TRATAMENTO_TRIBUTARIO) e o mesmo arredondamento (HALF_EVEN; valores a 2 casas, alíquotas a 4) da calculadora oficial. Alíquotas padrão a partir de 2027: CBS 11,2%, IBS UF 0,05%, IBS Mun 0,05% (parametrizáveis na tela, salvas no navegador). Conferido contra a API oficial em 2026, 2027 e 2028, sem diferenças.
3. **ICMS/ISS**: base CBS/IBS = valor − ICMS/ISS; opção de somar a CBS (ou CBS+IBS) na base do ICMS/ISS, com preço com ou sem ICMS/ISS embutido (bases resolvidas juntas, fechando ao centavo).
4. **Lista as reduções** vigentes, separadas em materiais (NCM) e serviços (NBS / LC 116).

## Uso
- `npm install && npm run build` gera `dist/index.html` (arquivo único).
- `npm test` roda os testes.

## Atualizar os dados oficiais
`python3 scripts/extrair_dados.py <calculadora-pro.db> src/dados/receita.json` e rebuild.

## Atualização automática (diária)
Uma tarefa agendada roda todo dia às 05:23 (horário de Brasília):
1. `scripts/atualizar_base.sh` baixa os scripts SQL (Flyway) do repositório ReceitaFederal/calculadora-rtc-regime-regular,
   monta a base com `scripts/montar_base.py` (sem Java) e regenera `src/dados/receita.json`.
2. Se a base mudou: testes, build e `scripts/conferir_online.mjs` (confere o motor contra a API online da Receita).
3. Sem base nova: confere o cálculo do app contra a API online mesmo assim (detecta mudança no programa da Receita).
4. Tudo certo: republica a página no mesmo link e grava a base nova no repositório. Com diferença, nada é publicado.
