# Consulta de Regime Tributário por CNPJ (PNs SAP B1)

Lê um Excel com **Código PN SAP** e **CNPJ** e gera outro Excel com o regime tributário de cada parceiro.

## Instalação (uma vez)
1. Instale o Node.js 18+ (https://nodejs.org)
2. Nesta pasta: `npm install`

## Uso
```bash
npm run modelo                                   # gera modelo_entrada.xlsx
node consulta-regime.js meus_pns.xlsx            # gera meus_pns_regime.xlsx
node consulta-regime.js meus_pns.xlsx saida.xlsx # nome de saída próprio
```
Aceita `.xlsx` ou `.csv` (separado por `;`). As colunas são localizadas pelo nome na 1ª linha
(ex.: "Código PN SAP", "CardCode", "CNPJ", "CNPJ/CPF") — veja `config.js`.

## Como o regime é definido
| Ordem | Regra | Resultado |
|---|---|---|
| 1 | Optante SIMEI | MEI |
| 2 | Optante do Simples Nacional | Simples Nacional |
| 3 | Último ano do histórico da Receita (ECF) | Lucro Real / Presumido / Arbitrado / Imune / Isenta |
| 4 | Nenhum dos anteriores | Não identificado (confirmar com o parceiro) |

- Fonte principal: **BrasilAPI**; reserva: **CNPJá Open** (5 consultas/min, só Simples/MEI).
- CNPJ repetido é consultado uma vez só; CPF é marcado como Pessoa Física; CNPJ inválido vira ERRO.
- Zeros à esquerda perdidos pelo Excel são recuperados automaticamente.
- **Simples "híbrido" (sublimite excedido / CRT 2) não existe em API pública** — só pelo XML da NF-e.

## Saída
- Aba **Regime Tributário**: código PN, CNPJ, razão social, regime, valor de/para SAP, detalhe,
  situação cadastral, datas de opção/exclusão do Simples, MEI, histórico Lucro Real/Presumido,
  UF, município, CNAE e fonte.
- Aba **Resumo**: quantidade por regime.

## Ajustar para o seu cadastro SAP
Edite `deParaSap` em `config.js` com os códigos/descrições do seu campo (ex.: tipo de tributação do PN).
