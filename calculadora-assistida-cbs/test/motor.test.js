import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { criarBase, calcular, identificarMaterial, identificarServico, relacaoReducoes, aliquotasPadrao, avaliar, normalizarLc } from '../src/motor.js';

const dados = JSON.parse(fs.readFileSync(new URL('../src/dados/receita.json', import.meta.url)));
const base = criarBase(dados, '2027-03-10');
const aliq = { CBS: 11.2, IBSUF: 0.05, IBSMun: 0.05 };

test('avaliador de fórmulas', () => {
  assert.equal(avaliar('2*(3+4)-1', {}), 13n * 10n ** 30n);
});

test('dispositivo médico 60%: igual à calculadora oficial', () => {
  const r = calcular(base, { cClassTrib: '200030', valor: 1000, aliquotas: aliq });
  assert.deepEqual([r.tributos.CBS.aliquotaEfetiva, r.tributos.CBS.devido, r.tributos.IBSUF.devido, r.total], [4.48, 44.8, 0.2, 45.2]);
});

test('CST 410 não destaca IBS/CBS', () => {
  const r = calcular(base, { cClassTrib: '410999', valor: 500, aliquotas: aliq });
  assert.equal(r.destaca, false);
  assert.equal(r.total, 0);
});

test('alíquota fixa da base oficial em 2026', () => {
  assert.deepEqual(aliquotasPadrao(dados, '2026-06-01', '221001'), { CBS: 3.285, IBSUF: 0.365, IBSMun: 0, origem: 'fixa' });
  assert.equal(aliquotasPadrao(dados, '2026-06-01', '000001').CBS, 0.9);
  assert.deepEqual(aliquotasPadrao(dados, '2027-01-01', '000001'), { CBS: 11.2, IBSUF: 0.05, IBSMun: 0.05, origem: 'parametro' });
  assert.equal(aliquotasPadrao(dados, '2027-01-01', '000001', { CBS: 10, IBSUF: 0.1, IBSMun: 0 }).CBS, 10);
});

test('identifica material e serviço', () => {
  assert.ok(identificarMaterial(base, '96190000').especificas.some((g) => g.classificacao.cClassTrib === '200035'));
  assert.equal(normalizarLc('04.01'), '4.01');
  assert.ok(identificarServico(base, { lc: '4.01' }).especificas.some((g) => g.classificacao.cClassTrib === '200029'));
});

test('relação de reduções separa materiais e serviços', () => {
  const l = relacaoReducoes(base);
  assert.ok(l.some((x) => x.material && x.classificacao.cClassTrib === '200030'));
  assert.ok(l.some((x) => x.servico && x.classificacao.cClassTrib === '200028'));
});

test('ICMS sai da base da CBS; CBS entra na base do ICMS e as bases fecham', async () => {
  const { calcularComTributoAtual } = await import('../src/motor.js');
  const e = { cClassTrib: '000001', valor: 1000, aliquotas: aliq };
  const semCbs = calcularComTributoAtual(base, e, { tributo: 'ICMS', aliquota: 18, valorInclui: true, naBase: 'nao' });
  assert.deepEqual([semCbs.atual.base, semCbs.atual.valor, semCbs.baseCibs, semCbs.resultado.tributos.CBS.devido], [1000, 180, 820, 91.84]);
  const comCbs = calcularComTributoAtual(base, e, { tributo: 'ICMS', aliquota: 18, valorInclui: true, naBase: 'cbs' });
  assert.equal(comCbs.baseCibs + comCbs.atual.valor, 1000);
  assert.equal(comCbs.atual.base, Math.round((1000 + comCbs.resultado.tributos.CBS.devido) * 100) / 100);
  const produto = calcularComTributoAtual(base, e, { tributo: 'ICMS', aliquota: 18, valorInclui: false, naBase: 'nao' });
  assert.deepEqual([produto.baseCibs, produto.atual.base, produto.atual.valor], [1000, 1219.51, 219.51]);
  const iss = calcularComTributoAtual(base, e, { tributo: 'ISS', aliquota: 5, valorInclui: true, naBase: 'nao' });
  assert.deepEqual([iss.atual.valor, iss.baseCibs], [50, 950]);
  assert.throws(() => calcularComTributoAtual(criarBase(dados, '2033-01-01'), e, { tributo: 'ICMS', aliquota: 18, valorInclui: true, naBase: 'nao' }), /extinto/);
});
