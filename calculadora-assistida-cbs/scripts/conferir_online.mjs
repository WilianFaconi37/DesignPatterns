// Confere o motor do app contra a calculadora oficial ONLINE da Receita (piloto-cbs.tributos.gov.br).
// Só compara se a versão da base online for a mesma embutida no app. Sai com código 1 se houver diferença.
// Uso: node scripts/conferir_online.mjs [data=2027-03-10]
import fs from 'node:fs';
import { criarBase, calcular, TRIBUTOS, aliquotasPadrao } from '../src/motor.js';

const API = process.env.API_RECEITA || 'https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api/calculadora';
const dados = JSON.parse(fs.readFileSync(new URL('../src/dados/receita.json', import.meta.url)));
const data = process.argv[2] || '2027-03-10';

const versao = await (await fetch(`${API}/dados-abertos/versao`)).json();
console.log(`Base do app ${dados.versaoBase} · base online ${versao.versaoDb}`);
if (versao.versaoDb !== dados.versaoBase) {
  console.log('VERSOES_DIFERENTES: conferência online pulada.');
  process.exit(0);
}
const base = criarBase(dados, data);
const ncmValido = (p) => Object.keys(dados.ncm).find((k) => k.length === 8 && k.startsWith(p));
const nbsValido = (p) => Object.keys(dados.nbs).find((k) => k.length === 9 && k.startsWith(p));
const valores = [100, 1234.57, 0.37, 99999.99, 15.55];
const BLOQUEADO = Symbol('bloqueado');
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Chamadas espaçadas e com nova tentativa: o firewall da Receita recusa rajadas (página "Request Rejected").
async function chamar(op) {
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    await espera(400 * (tentativa + 1));
    const r = await fetch(`${API}/regime-geral`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
    const texto = await r.text();
    if (texto.startsWith('{')) return r.ok ? JSON.parse(texto) : null;
  }
  return BLOQUEADO;
}
let bloqueados = 0;
let iguais = 0; let comValor = 0; let diferencas = 0; let recusados = 0; let n = 0;
for (const c of base.porCodigo.values()) {
  const v = dados.vinculosNcm.find((x) => x.cClassTrib === c.cClassTrib);
  const vs = dados.vinculosNbs.find((x) => x.cClassTrib === c.cClassTrib) || dados.lcNbs.find((x) => x.cClassTrib === c.cClassTrib);
  const item = c.nomenclatura === 'NBS' || (!v && vs) ? { nbs: vs ? nbsValido(vs.prefixo || vs.nbs) : '115021000' } : { ncm: v ? ncmValido(v.prefixo) : '30064020' };
  if (!item.ncm && !item.nbs) continue;
  const aliq = aliquotasPadrao(dados, data, c.cClassTrib);
  const valor = valores[n++ % valores.length];
  const op = { id: 'conferencia', versao: '1.0.0', dhFatoGerador: `${data}T10:00:00-03:00`, municipio: 3550308, uf: 'SP',
    itens: [{ numero: 1, ...item, cst: c.cst, cClassTrib: c.cClassTrib, baseCalculo: valor, quantidade: 1, unidade: 'UN',
      ...(data >= '2027' ? { aliquotasNominais: { cbs: aliq.CBS, ibsEstadual: aliq.IBSUF, ibsMunicipal: aliq.IBSMun } } : {}) }] };
  const j = await chamar(op);
  if (j === BLOQUEADO) { bloqueados++; continue; } // firewall da Receita recusou a chamada
  if (!j) { recusados++; continue; } // a própria API recusa (exige IS, tributação regular, etc.)
  const ib = j.objetos?.[0]?.tribCalc?.IBSCBS?.gIBSCBS;
  const api = ib ? { CBS: Number(ib.gCBS?.vCBS), IBSUF: Number(ib.gIBSUF?.vIBSUF), IBSMun: Number(ib.gIBSMun?.vIBSMun) } : null;
  let meu;
  try { const x = calcular(base, { cClassTrib: c.cClassTrib, valor, aliquotas: aliq }); meu = x.destaca ? Object.fromEntries(TRIBUTOS.map((t) => [t, x.tributos[t].devido])) : null; } catch (e) { meu = { erro: e.message }; }
  const igual = (!api && !meu) || (api && meu && !meu.erro && TRIBUTOS.every((t) => api[t] === meu[t]));
  if (igual) { iguais++; if (api) comValor++; } else { diferencas++; console.log('DIFERENCA', c.cClassTrib, valor, JSON.stringify(api), JSON.stringify(meu)); }
}
console.log(JSON.stringify({ data, iguais, comValor, diferencas, recusados, bloqueados }));
if (comValor < 20) { console.log('POUCAS_CONFERENCIAS: a API online respondeu pouco; conferência inconclusiva.'); }
process.exit(diferencas ? 1 : 0);
