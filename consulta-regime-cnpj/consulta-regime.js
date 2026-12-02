#!/usr/bin/env node
// ============================================================
//  Consulta de Regime Tributário por CNPJ (PNs do SAP Business One)
//
//  Uso:
//    node consulta-regime.js entrada.xlsx            -> gera entrada_regime.xlsx
//    node consulta-regime.js entrada.xlsx saida.xlsx
//    node consulta-regime.js --modelo                -> gera modelo_entrada.xlsx
//
//  Fontes (grátis, sem chave):
//    1) BrasilAPI  - Simples/MEI + histórico Lucro Real/Presumido (base aberta da Receita)
//    2) CNPJá Open - reserva, quando a BrasilAPI falhar (Simples/MEI apenas)
// ============================================================

const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const config = require('./config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const normalizar = (txt) =>
  String(txt ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ---------- CNPJ ----------

function limparDocumento(valor) {
  if (valor && typeof valor === 'object' && 'result' in valor) valor = valor.result; // célula com fórmula
  if (valor && typeof valor === 'object' && 'text' in valor) valor = valor.text; // hyperlink/rich text
  const d = String(valor ?? '').replace(/\D/g, '');
  if (!d) return '';
  // Excel costuma "comer" zeros à esquerda: decide entre CPF e CNPJ pelos dígitos verificadores
  if (d.length >= 14) return d;
  const comoCnpj = d.padStart(14, '0');
  const comoCpf = d.length <= 11 ? d.padStart(11, '0') : '';
  if (d.length === 11 && cpfValido(d)) return d;
  if (cnpjValido(comoCnpj)) return comoCnpj;
  if (comoCpf && cpfValido(comoCpf)) return comoCpf;
  return d.length > 11 ? comoCnpj : d;
}

function cpfValido(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n) => {
    const soma = c.slice(0, n).split('').reduce((s, x, i) => s + Number(x) * (n + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

function cnpjValido(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const calc = (base) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = base.split('').reduce((s, n, i) => s + Number(n) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(c.slice(0, 12));
  const d2 = calc(c.slice(0, 12) + d1);
  return c.endsWith(`${d1}${d2}`);
}

const formatarCnpj = (c) =>
  c.length === 14
    ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    : c.length === 11
      ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
      : c;

// ---------- Datas ----------

function dataBR(iso) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
}

// ---------- HTTP ----------

async function buscarJson(url) {
  for (let t = 1; t <= config.tentativas; t++) {
    try {
      const resp = await fetch(url, { headers: { Accept: 'application/json' } });
      if (resp.status === 404) return { naoEncontrado: true };
      if (resp.status === 429 || resp.status >= 500) {
        await sleep(3000 * t);
        continue;
      }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return { dados: await resp.json() };
    } catch (e) {
      if (t === config.tentativas) return { erro: e.message };
      await sleep(2000 * t);
    }
  }
  return { erro: 'limite de consultas atingido' };
}

// ---------- Interpretação das respostas ----------

const FORMAS = {
  'LUCRO PRESUMIDO': 'Lucro Presumido',
  'LUCRO REAL': 'Lucro Real',
  'LUCRO ARBITRADO': 'Lucro Arbitrado',
  'IMUNE DO IRPJ': 'Imune do IRPJ',
  'ISENTA DO IRPJ': 'Isenta do IRPJ',
};

function deBrasilApi(d) {
  const r = {
    razaoSocial: d.razao_social || '',
    nomeFantasia: d.nome_fantasia || '',
    situacao: d.descricao_situacao_cadastral || '',
    uf: d.uf || '',
    municipio: d.municipio || '',
    cnae: d.cnae_fiscal ? `${d.cnae_fiscal} - ${d.cnae_fiscal_descricao || ''}` : '',
    naturezaJuridica: d.natureza_juridica || '',
    optanteSimples: d.opcao_pelo_simples === true ? 'Sim' : d.opcao_pelo_simples === false ? 'Não' : '',
    dataOpcaoSimples: dataBR(d.data_opcao_pelo_simples),
    dataExclusaoSimples: dataBR(d.data_exclusao_do_simples),
    mei: d.opcao_pelo_mei === true ? 'Sim' : d.opcao_pelo_mei === false ? 'Não' : '',
    regimeAnoBase: '',
    historico: '',
    fonte: 'BrasilAPI',
  };

  // Histórico de Lucro Real/Presumido/etc. (pode ter vários anos)
  const hist = Array.isArray(d.regime_tributario) ? [...d.regime_tributario] : [];
  hist.sort((a, b) => Number(b.ano) - Number(a.ano));
  r.historico = hist.map((h) => `${h.ano}: ${FORMAS[String(h.forma_de_tributacao).toUpperCase()] || h.forma_de_tributacao}`).join(' | ');

  if (d.opcao_pelo_mei === true) {
    r.regime = 'MEI';
    r.detalhe = `Optante SIMEI desde ${dataBR(d.data_opcao_pelo_mei)}`;
  } else if (d.opcao_pelo_simples === true) {
    r.regime = 'Simples Nacional';
    r.detalhe = `Optante desde ${r.dataOpcaoSimples}`;
  } else if (hist.length) {
    const ult = hist[0];
    r.regime = FORMAS[String(ult.forma_de_tributacao).toUpperCase()] || ult.forma_de_tributacao;
    r.regimeAnoBase = ult.ano;
    r.detalhe = `Último ano informado na Receita: ${ult.ano}`;
    if (r.dataExclusaoSimples) r.detalhe += ` (excluída do Simples em ${r.dataExclusaoSimples})`;
  } else {
    r.regime = 'Não identificado';
    r.detalhe = 'Não é Simples/MEI e não há histórico de Lucro Real/Presumido na base aberta — confirmar com o parceiro';
  }
  return r;
}

function deCnpja(d) {
  const simples = d.company?.simples || {};
  const simei = d.company?.simei || {};
  const r = {
    razaoSocial: d.company?.name || '',
    nomeFantasia: d.alias || '',
    situacao: d.status?.text || '',
    uf: d.address?.state || '',
    municipio: d.address?.city || '',
    cnae: d.mainActivity ? `${d.mainActivity.id} - ${d.mainActivity.text}` : '',
    naturezaJuridica: d.company?.nature?.text || '',
    optanteSimples: simples.optant === true ? 'Sim' : simples.optant === false ? 'Não' : '',
    dataOpcaoSimples: dataBR(simples.since),
    dataExclusaoSimples: '',
    mei: simei.optant === true ? 'Sim' : simei.optant === false ? 'Não' : '',
    regimeAnoBase: '',
    historico: '',
    fonte: 'CNPJá',
  };
  if (simei.optant) {
    r.regime = 'MEI';
    r.detalhe = `Optante SIMEI desde ${dataBR(simei.since)}`;
  } else if (simples.optant) {
    r.regime = 'Simples Nacional';
    r.detalhe = `Optante desde ${r.dataOpcaoSimples}`;
  } else {
    r.regime = 'Não identificado';
    r.detalhe = 'Não optante do Simples (provável Lucro Real ou Presumido) — fonte reserva não informa qual';
  }
  return r;
}

let ultimaCnpja = 0;

async function consultarCnpj(cnpj) {
  const b = await buscarJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
  await sleep(config.esperaBrasilApiMs);
  if (b.dados) return deBrasilApi(b.dados);
  if (b.naoEncontrado) return { regime: 'Não identificado', detalhe: 'CNPJ não encontrado na Receita', fonte: 'BrasilAPI' };

  // Reserva: CNPJá (respeitando 5 consultas/minuto)
  const espera = config.esperaCnpjaMs - (Date.now() - ultimaCnpja);
  if (espera > 0) await sleep(espera);
  ultimaCnpja = Date.now();
  const c = await buscarJson(`https://open.cnpja.com/office/${cnpj}`);
  if (c.dados) return deCnpja(c.dados);
  if (c.naoEncontrado) return { regime: 'Não identificado', detalhe: 'CNPJ não encontrado', fonte: 'CNPJá' };
  return { regime: 'ERRO', detalhe: `Falha na consulta: BrasilAPI (${b.erro}) / CNPJá (${c.erro})`, fonte: '' };
}

// ---------- Excel ----------

function acharColuna(cabecalho, candidatos) {
  const alvos = candidatos.map(normalizar);
  for (const alvo of alvos) {
    const i = cabecalho.findIndex((h) => h === alvo);
    if (i >= 0) return i;
  }
  for (const alvo of alvos) {
    const i = cabecalho.findIndex((h) => h && h.includes(alvo));
    if (i >= 0) return i;
  }
  return -1;
}

async function lerEntrada(arquivo) {
  const wb = new ExcelJS.Workbook();
  if (arquivo.toLowerCase().endsWith('.csv')) await wb.csv.readFile(arquivo, { parserOptions: { delimiter: ';' } });
  else await wb.xlsx.readFile(arquivo);
  const ws = wb.worksheets[0];

  const cab = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => (cab[col - 1] = normalizar(cell.text)));

  const iCnpj = acharColuna(cab, config.colunasCnpj);
  let iCod = acharColuna(cab, config.colunasCodigo);
  if (iCnpj < 0) throw new Error('Não encontrei a coluna de CNPJ na primeira linha da planilha.');
  if (iCod === iCnpj) iCod = -1;

  const linhas = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const codigo = iCod >= 0 ? row.getCell(iCod + 1).text.trim() : '';
    const cnpjOriginal = row.getCell(iCnpj + 1).value;
    if (!codigo && (cnpjOriginal === null || cnpjOriginal === undefined || cnpjOriginal === '')) continue;
    linhas.push({ codigo, cnpjOriginal: row.getCell(iCnpj + 1).text, cnpj: limparDocumento(cnpjOriginal) });
  }
  return linhas;
}

const COLUNAS = [
  { header: 'Código PN SAP', key: 'codigo', width: 16 },
  { header: 'CNPJ', key: 'cnpjFmt', width: 20 },
  { header: 'Razão Social', key: 'razaoSocial', width: 42 },
  { header: 'Regime Tributário', key: 'regime', width: 20 },
  { header: 'Valor p/ SAP (de/para)', key: 'valorSap', width: 22 },
  { header: 'Detalhe', key: 'detalhe', width: 55 },
  { header: 'Situação Cadastral', key: 'situacao', width: 16 },
  { header: 'Optante Simples', key: 'optanteSimples', width: 14 },
  { header: 'Data Opção Simples', key: 'dataOpcaoSimples', width: 16 },
  { header: 'Data Exclusão Simples', key: 'dataExclusaoSimples', width: 18 },
  { header: 'MEI', key: 'mei', width: 8 },
  { header: 'Histórico Lucro Real/Presumido', key: 'historico', width: 45 },
  { header: 'UF', key: 'uf', width: 6 },
  { header: 'Município', key: 'municipio', width: 22 },
  { header: 'CNAE Principal', key: 'cnae', width: 45 },
  { header: 'Natureza Jurídica', key: 'naturezaJuridica', width: 30 },
  { header: 'Fonte', key: 'fonte', width: 11 },
];

const CORES = {
  'Simples Nacional': 'FFC6EFCE',
  MEI: 'FFDDEBF7',
  'Lucro Presumido': 'FFFFEB9C',
  'Lucro Real': 'FFF8CBAD',
  'Não identificado': 'FFD9D9D9',
  ERRO: 'FFFFC7CE',
};

async function gravarSaida(arquivo, resultados) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Regime Tributário');
  ws.columns = COLUNAS;
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUNAS.length } };

  for (const r of resultados) {
    const row = ws.addRow(r);
    const cor = CORES[r.regime];
    if (cor) row.getCell('regime').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cor } };
  }

  // Aba de resumo
  const resumo = wb.addWorksheet('Resumo');
  resumo.columns = [
    { header: 'Regime Tributário', key: 'regime', width: 22 },
    { header: 'Quantidade', key: 'qtd', width: 12 },
  ];
  resumo.getRow(1).font = { bold: true };
  const cont = {};
  resultados.forEach((r) => (cont[r.regime] = (cont[r.regime] || 0) + 1));
  Object.entries(cont)
    .sort((a, b) => b[1] - a[1])
    .forEach(([regime, qtd]) => resumo.addRow({ regime, qtd }));
  resumo.addRow({ regime: 'TOTAL', qtd: resultados.length }).font = { bold: true };

  await wb.xlsx.writeFile(arquivo);
}

async function gerarModelo() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('PNs');
  ws.columns = [
    { header: 'Código PN SAP', key: 'c', width: 18 },
    { header: 'CNPJ', key: 'n', width: 22 },
  ];
  ws.getColumn(2).numFmt = '@';
  ws.addRow({ c: 'C000001', n: '00.000.000/0001-91' });
  ws.addRow({ c: 'F000001', n: '33000167000101' });
  await wb.xlsx.writeFile('modelo_entrada.xlsx');
  console.log('Modelo gerado: modelo_entrada.xlsx');
}

// ---------- Principal ----------

async function main() {
  const [entrada, saidaArg] = process.argv.slice(2);
  if (!entrada || entrada === '-h' || entrada === '--help') {
    console.log('Uso: node consulta-regime.js <entrada.xlsx|.csv> [saida.xlsx]\n     node consulta-regime.js --modelo');
    process.exit(entrada ? 0 : 1);
  }
  if (entrada === '--modelo') return gerarModelo();
  if (!fs.existsSync(entrada)) throw new Error(`Arquivo não encontrado: ${entrada}`);

  const saida = saidaArg || path.join(path.dirname(entrada), `${path.parse(entrada).name}_regime.xlsx`);
  const linhas = await lerEntrada(entrada);
  console.log(`${linhas.length} linha(s) lidas de ${entrada}\n`);

  const cache = new Map(); // CNPJ repetido = consulta uma vez só
  const resultados = [];

  for (const [i, l] of linhas.entries()) {
    let info;
    if (l.cnpj.length === 11 && cpfValido(l.cnpj)) {
      info = { regime: 'Pessoa Física (CPF)', detalhe: 'Documento é CPF — não se aplica', fonte: '' };
    } else if (!cnpjValido(l.cnpj)) {
      info = { regime: 'ERRO', detalhe: `CNPJ inválido: "${l.cnpjOriginal}"`, fonte: '' };
    } else if (cache.has(l.cnpj)) {
      info = cache.get(l.cnpj);
    } else {
      info = await consultarCnpj(l.cnpj);
      if (info.regime !== 'ERRO') cache.set(l.cnpj, info);
    }

    const r = {
      ...info,
      codigo: l.codigo,
      cnpjFmt: formatarCnpj(l.cnpj) || l.cnpjOriginal,
      valorSap: config.deParaSap[info.regime] ?? '',
    };
    resultados.push(r);
    console.log(`[${i + 1}/${linhas.length}] ${r.codigo.padEnd(12)} ${r.cnpjFmt.padEnd(18)} ${r.regime}${r.razaoSocial ? ' - ' + r.razaoSocial : ''}`);
  }

  await gravarSaida(saida, resultados);
  console.log(`\nConcluído! Resultado salvo em: ${saida}`);
}

main().catch((e) => {
  console.error('ERRO:', e.message);
  process.exit(1);
});
