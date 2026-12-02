// ============================================================
//  CONFIGURAÇÕES — ajuste aqui sem mexer no programa principal
// ============================================================

module.exports = {
  // Nomes possíveis das colunas no Excel de entrada (sem diferenciar maiúsculas/acentos).
  colunasCodigo: ['codigo pn sap', 'codigo pn', 'cod pn', 'cardcode', 'codigo', 'pn'],
  colunasCnpj: ['cnpj', 'cnpj/cpf', 'cpf/cnpj', 'taxid', 'licTradNum'],

  // Espera entre consultas (ms). A BrasilAPI aceita uso moderado; a CNPJá grátis aceita 5/minuto.
  esperaBrasilApiMs: 600,
  esperaCnpjaMs: 12500,
  tentativas: 3,

  // ----------------------------------------------------------
  //  DE/PARA: regime encontrado -> valor do SEU cadastro no SAP B1
  //  Deixe como está por enquanto; depois trocamos pelos seus códigos/descrições.
  //  A chave é o "Regime Tributário" que o programa gera.
  // ----------------------------------------------------------
  deParaSap: {
    'MEI': 'MEI',
    'Simples Nacional': 'Simples Nacional',
    'Lucro Presumido': 'Lucro Presumido',
    'Lucro Real': 'Lucro Real',
    'Lucro Arbitrado': 'Lucro Arbitrado',
    'Imune do IRPJ': 'Imune',
    'Isenta do IRPJ': 'Isenta',
    'Pessoa Física (CPF)': 'Pessoa Física',
    'Não identificado': '',
  },
};
