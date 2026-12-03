import dadosEmbutidos from './dados/receita.json';
import {
  criarBase, calcular, calcularComTributoAtual, aliquotasPadrao, identificarMaterial, identificarServico, classificacoesGerais,
  relacaoReducoes, maiorReducao, PARAMETROS_PADRAO, formatarNcm, formatarNbs, normalizarLc, TRIBUTOS, NOME_TRIBUTO,
} from './motor.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (n, casas = 2) => `${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas })}%`;
const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

// Base embutida no app; ao abrir, tenta a base mais recente publicada no GitHub (atualizada todo dia
// pela tarefa agendada). Sem internet ou se a busca falhar, segue com a embutida.
export const URL_DADOS = 'https://raw.githubusercontent.com/wilianfaconi37/designpatterns/claude/trusting-lovelace-90fma6/calculadora-assistida-cbs/src/dados/receita.json';
let dados = dadosEmbutidos;
let origemBase = 'embutida';
let base = criarBase(dados, $('data').value);
let tipoAtual = null;

function mostrarVersao() {
  const quando = origemBase === 'online' ? 'atualizada online' : 'embutida no app';
  $('versao').textContent = `Base oficial ${dados.versaoBase} (${quando})`;
  $('rodape').textContent = `Tabelas e fórmulas: ReceitaFederal/calculadora-rtc-regime-regular · base ${dados.versaoBase} (${quando}). `
    + 'Ferramenta de apoio: a decisão final sobre cada enquadramento é do responsável fiscal.';
}
mostrarVersao();

// ---------- navegação ----------
function abrirAba(nome) {
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('ativa', b.dataset.aba === nome);
  for (const s of document.querySelectorAll('.aba')) s.hidden = s.id !== `aba-${nome}`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => abrirAba(b.dataset.aba));

// ---------- componentes ----------
function etiquetaReducao(r) {
  if (r >= 100) return '<span class="tag zero">alíquota zero</span>';
  if (r > 0) return `<span class="tag red">redução ${pct(r)}</span>`;
  return '<span class="tag cheia">sem redução</span>';
}

function cartaoClassificacao(g, codigo) {
  const c = g.classificacao;
  const itens = g.itens?.length
    ? `<details><summary>Texto do anexo (${g.itens.length}) — confirme se o item se enquadra</summary><ul>${
      g.itens.map((i) => `<li><b>Anexo ${esc(i.anexo)}, item ${esc(i.item)}:</b> ${esc(i.texto)}</li>`).join('')}</ul></details>` : '';
  return `<div class="classif">
    <div class="classif-topo"><b>${esc(c.cClassTrib)}</b> · CST ${esc(c.cst)} ${etiquetaReducao(g.reducao ?? maiorReducao(base, c))}
      <button class="calc" data-cc="${esc(c.cClassTrib)}" data-cod="${esc(codigo || '')}">Calcular</button></div>
    <div>${esc(c.descricao)}</div>
    <small>${esc(c.fundamentacao?.curto || '')}${g.origens?.length ? ` · encontrado por ${esc(g.origens.slice(0, 3).join('; '))}${g.origens.length > 3 ? '…' : ''}` : ''}</small>
    ${itens}
  </div>`;
}

function listaGerais(tipo, codigo) {
  const gerais = classificacoesGerais(base, tipo)
    .filter((c) => c.cst !== '000' && c.cst !== '410')
    .map((c) => ({ classificacao: c, reducao: maiorReducao(base, c) }))
    .sort((a, b) => b.reducao - a.reducao || a.classificacao.cClassTrib.localeCompare(b.classificacao.cClassTrib));
  return `<details class="gerais"><summary>Classificações que dependem da operação, não da ${tipo === 'material' ? 'NCM' : 'NBS'} (${gerais.length})</summary>
    <p class="dica">Valem conforme quem compra, onde ou como (órgão público, ZFM, produtor rural, exportação, suspensão…). Use só se a operação se enquadrar.</p>
    ${gerais.map((g) => cartaoClassificacao(g, codigo)).join('')}</details>`;
}

function integral(codigo) {
  const c = base.classificacao('000001');
  return c ? cartaoClassificacao({ classificacao: c, reducao: 0, origens: ['regra geral'] }, codigo) : '';
}

// ---------- 1. identificar ----------
for (const b of document.querySelectorAll('.escolha')) {
  b.addEventListener('click', () => {
    tipoAtual = b.dataset.tipo;
    for (const x of document.querySelectorAll('.escolha')) x.classList.toggle('ativa', x === b);
    for (const t of ['material', 'servico', 'naoonerosa']) $(`id-${t}`).hidden = t !== tipoAtual;
    if (tipoAtual === 'naoonerosa') mostrarNaoOnerosa();
    $(`id-${tipoAtual}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function mostrarMaterial() {
  const ncm = soDigitos($('ncm').value);
  if (!ncm) { $('res-material').innerHTML = ''; return; }
  const r = identificarMaterial(base, ncm);
  const desc = r.descricao ? `<p><b>NCM ${esc(formatarNcm(ncm))}</b> — ${esc(r.descricao)}</p>` : `<p class="erro">NCM ${esc(formatarNcm(ncm))} não encontrada na tabela oficial. Confira o código.</p>`;
  const passo = r.especificas.length
    ? `<h3>Esta NCM aparece em ${r.especificas.length} classificação(ões) com tratamento específico</h3>
       <p class="dica">Abra o texto do anexo e confirme se o produto está descrito. Se não estiver, o item segue a tributação integral (000001).</p>
       ${r.especificas.map((g) => cartaoClassificacao(g, ncm)).join('')}`
    : '<h3>Nenhum anexo de redução cita esta NCM</h3><p class="dica">Sem condição especial da operação, a tributação é integral.</p>';
  $('res-material').innerHTML = `${desc}${passo}<h3>Regra geral</h3>${integral(ncm)}${listaGerais('material', ncm)}`;
}

function mostrarServico() {
  const lc = $('lc').value.trim();
  const nbs = soDigitos($('nbs').value);
  if (!lc && !nbs) { $('res-servico').innerHTML = ''; return; }
  const r = identificarServico(base, { lc: lc ? normalizarLc(lc) : null, nbs });
  let html = '';
  if (lc) {
    html += r.descricaoLc ? `<p><b>Item LC 116 ${esc(normalizarLc(lc))}</b> — ${esc(r.descricaoLc)}</p>` : `<p class="erro">Item ${esc(lc)} não encontrado na LC 116.</p>`;
    if (r.nbsLista.length) {
      html += `<details open><summary>NBS correlacionadas a este item (${r.nbsLista.length}) — escolha a que descreve o serviço</summary>
        <table><thead><tr><th>NBS</th><th>Descrição</th><th>cClassTrib</th><th></th></tr></thead><tbody>${
        r.nbsLista.map((x) => {
          const c = base.classificacao(x.cClassTrib);
          return `<tr><td>${esc(formatarNbs(x.nbs))}</td><td>${esc(x.descricao)}</td><td>${esc(x.cClassTrib)} ${c ? etiquetaReducao(maiorReducao(base, c)) : ''}</td>
            <td><button class="calc" data-cc="${esc(x.cClassTrib)}" data-cod="${esc(x.nbs)}" data-tipo="servico">Calcular</button></td></tr>`;
        }).join('')}</tbody></table></details>`;
    }
  }
  if (nbs) html += r.descricaoNbs ? `<p><b>NBS ${esc(formatarNbs(nbs))}</b> — ${esc(r.descricaoNbs)}</p>` : `<p class="erro">NBS ${esc(nbs)} não encontrada na tabela oficial.</p>`;
  const especiais = r.especificas.filter((g) => g.classificacao.cClassTrib !== '000001');
  html += especiais.length
    ? `<h3>Classificações com tratamento específico encontradas (${especiais.length})</h3>
       <p class="dica">Confirme a descrição de cada uma. Ex.: 200052 (profissões intelectuais, 30%) exige profissional de profissão regulamentada; 200028/200029 exigem que o serviço seja de educação/saúde conforme o anexo.</p>
       ${especiais.map((g) => cartaoClassificacao(g, nbs || r.nbsLista[0]?.nbs)).join('')}`
    : '<h3>Nenhuma redução específica encontrada para este serviço</h3>';
  html += `<h3>Regra geral</h3>${integral(nbs)}${listaGerais('servico', nbs)}`;
  $('res-servico').innerHTML = html;
}

function mostrarNaoOnerosa() {
  const lista = base.classificacoes.filter((c) => c.cst === '410' && base.classificacao(c.cClassTrib) === c)
    .sort((a, b) => a.cClassTrib.localeCompare(b.cClassTrib));
  $('res-naoonerosa').innerHTML = lista.map((c) => cartaoClassificacao({ classificacao: c, reducao: 0 }, '')).join('');
}

$('form-ncm').addEventListener('submit', (e) => { e.preventDefault(); mostrarMaterial(); });
$('form-servico').addEventListener('submit', (e) => { e.preventDefault(); mostrarServico(); });
$('lista-lc').innerHTML = Object.entries(dados.lc116).filter(([k]) => k.includes('.'))
  .map(([k, v]) => `<option value="${esc(k)}">${esc(v.slice(0, 90))}</option>`).join('');

// ---------- 2. calculadora ----------
function preencherListaCclass() {
  $('lista-cclass').innerHTML = [...base.porCodigo.values()].sort((a, b) => a.cClassTrib.localeCompare(b.cClassTrib))
    .map((c) => {
      const r = maiorReducao(base, c);
      return `<option value="${esc(c.cClassTrib)}">${esc(`${c.descricao.slice(0, 80)}${r ? ` (${r}%)` : ''}`)}</option>`;
    }).join('');
}

function cclassDoCampo() {
  const v = $('c-cclass').value.trim();
  const m = v.match(/^\d{6}/);
  if (m) return m[0];
  const achado = [...base.porCodigo.values()].find((c) => c.descricao.toLowerCase().includes(v.toLowerCase()));
  return achado?.cClassTrib || v;
}

// ---------- parametrização das alíquotas padrão ----------
const CHAVE_PARAM = 'calc-cbs-ibs:aliquotas';
function lerParametros() {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_PARAM) || 'null');
    if (p && ['CBS', 'IBSUF', 'IBSMun'].every((k) => Number.isFinite(p[k]))) return p;
  } catch { /* navegador sem armazenamento: usa o padrão */ }
  return { ...PARAMETROS_PADRAO };
}
let parametros = lerParametros();
function mostrarParametros() {
  $('p-cbs').value = parametros.CBS; $('p-ibsuf').value = parametros.IBSUF; $('p-ibsmun').value = parametros.IBSMun;
  const f = (n) => pct(n, 4);
  $('p-resumo').textContent = `CBS ${f(parametros.CBS)} · IBS UF ${f(parametros.IBSUF)} · IBS Mun ${f(parametros.IBSMun)}`;
}
function aplicarParametros(novos, msg) {
  parametros = novos;
  let salvo = true;
  try { localStorage.setItem(CHAVE_PARAM, JSON.stringify(novos)); } catch { salvo = false; }
  mostrarParametros();
  $('p-msg').textContent = salvo ? msg : `${msg} (vale até fechar a página: este navegador não permite salvar)`;
  atualizarAliquotas();
  if (!$('c-resultado').hidden) executarCalculo();
}
$('form-param').addEventListener('submit', (e) => {
  e.preventDefault();
  aplicarParametros({ CBS: Number($('p-cbs').value), IBSUF: Number($('p-ibsuf').value), IBSMun: Number($('p-ibsmun').value) }, 'Parâmetros salvos.');
});
$('p-restaurar').addEventListener('click', () => aplicarParametros({ ...PARAMETROS_PADRAO }, 'Padrão restaurado.'));
mostrarParametros();

function atualizarAliquotas() {
  const cc = cclassDoCampo();
  const a = aliquotasPadrao(dados, base.data, cc, parametros);
  $('c-cbs').value = a.CBS; $('c-ibsuf').value = a.IBSUF; $('c-ibsmun').value = a.IBSMun;
  $('c-origem').textContent = {
    'base oficial': 'Alíquotas de 2026 da base oficial (CBS 0,9% e IBS 0,1%, fase de teste).',
    fixa: `Alíquota fixa própria do cClassTrib ${cc} na base oficial.`,
    parametro: 'Alíquotas da parametrização (padrão CBS 11,2% · IBS UF 0,05% · IBS Mun 0,05%). Você pode alterar aqui só para este cálculo ou em “Parametrização das alíquotas padrão”.',
  }[a.origem];
}

// padrões por tributo: ICMS 18% com CBS na base; ISS 5% sem CBS na base
const PADRAO_ATUAL = { ICMS: { aliq: 18, base: 'cbs' }, ISS: { aliq: 5, base: 'nao' } };
const tributoAtual = () => ($('c-tipo').value === 'material' ? 'ICMS' : 'ISS');
let ultimoTributoAtual = 'ICMS';
$('c-tipo').addEventListener('change', () => {
  $('c-codigo-rotulo').textContent = $('c-tipo').value === 'material' ? 'NCM' : 'NBS';
  const t = tributoAtual();
  for (const e of document.querySelectorAll('.rot-atual')) e.textContent = t;
  for (const o of $('c-atual-inclui').options) o.textContent = o.value === 'sim' ? `o preço com ${t} embutido (valor da nota)` : `o valor do ${t === 'ICMS' ? 'produto' : 'serviço'}, sem ${t}`;
  if (t !== ultimoTributoAtual) { $('c-atual-aliq').value = PADRAO_ATUAL[t].aliq; $('c-atual-base').value = PADRAO_ATUAL[t].base; ultimoTributoAtual = t; }
});
$('c-atual-usar').addEventListener('change', () => {
  for (const id of ['c-atual-aliq', 'c-atual-inclui', 'c-atual-base']) $(id).disabled = $('c-atual-usar').value !== 'sim';
});
$('c-cclass').addEventListener('change', atualizarAliquotas);

function irParaCalculadora(cc, codigo, tipo) {
  $('c-cclass').value = cc;
  if (tipo) $('c-tipo').value = tipo;
  else if (tipoAtual === 'servico' || tipoAtual === 'material') $('c-tipo').value = tipoAtual;
  $('c-tipo').dispatchEvent(new Event('change'));
  $('c-codigo').value = codigo || '';
  atualizarAliquotas();
  abrirAba('calcular');
  executarCalculo();
}

document.body.addEventListener('click', (e) => {
  const b = e.target.closest('button.calc');
  if (b) irParaCalculadora(b.dataset.cc, b.dataset.cod, b.dataset.tipo);
});

function conferirEnquadramento(cc, tipo, codigo) {
  const cd = soDigitos(codigo);
  if (!cd) return '';
  const lista = tipo === 'material' ? dados.vinculosNcm : dados.vinculosNbs;
  const exigeLista = lista.some((v) => v.cClassTrib === cc) || (tipo === 'servico' && base.lcNbs.some((x) => x.cClassTrib === cc && cc !== '000001'));
  if (!exigeLista) return '';
  const vinc = tipo === 'material' ? base.vinculosDoNcm(cd) : [...base.vinculosDoNbs(cd), ...base.itensLcDoNbs(cd)];
  return vinc.some((v) => v.cClassTrib === cc) ? `<p class="ok">✓ ${tipo === 'material' ? 'NCM' : 'NBS'} ${esc(tipo === 'material' ? formatarNcm(cd) : formatarNbs(cd))} consta na lista oficial do cClassTrib ${esc(cc)}.</p>`
    : `<p class="alerta">⚠ ${tipo === 'material' ? 'NCM' : 'NBS'} ${esc(cd)} não consta na lista oficial do cClassTrib ${esc(cc)}. A calculadora oficial recusaria esta combinação.</p>`;
}

function blocoAtual(comp) {
  const a = comp.atual;
  if (!a) {
    return `<p class="dica">Sem ICMS/ISS: a base da CBS/IBS é o valor informado. Total com CBS/IBS por fora: <b>${moeda(comp.totalDocumento)}</b>.</p>`;
  }
  const t = a.tributo;
  const naBase = { nao: `não entra na base do ${t}`, cbs: `CBS (${moeda(a.somadoNaBase)}) somada à base do ${t}`, cbsibs: `CBS + IBS (${moeda(a.somadoNaBase)}) somados à base do ${t}` }[a.naBase];
  const passos = a.valorInclui
    ? [`Valor informado (já com ${t} embutido): ${moeda(comp.valorOperacao)}`,
      `Base do ${t} = valor${a.somadoNaBase ? ' + ' + (a.naBase === 'cbs' ? 'CBS' : 'CBS/IBS') : ''} = ${moeda(a.base)} → ${t} ${pct(a.aliquota)} = ${moeda(a.valor)}`,
      `Base da CBS/IBS = valor − ${t} = ${moeda(comp.valorOperacao)} − ${moeda(a.valor)} = ${moeda(comp.baseCibs)}`]
    : [`Valor do ${t === 'ICMS' ? 'produto' : 'serviço'} (sem ${t}) = base da CBS/IBS: ${moeda(comp.baseCibs)}`,
      `Base do ${t} = (valor${a.somadoNaBase ? ' + ' + (a.naBase === 'cbs' ? 'CBS' : 'CBS/IBS') : ''}) ÷ (1 − ${pct(a.aliquota)}) = ${moeda(a.base)} → ${t} = ${moeda(a.valor)} (por dentro)`,
      `Preço com ${t} embutido: ${moeda(comp.valorOperacao)}`];
  if (a.valorInclui && a.somadoNaBase) passos.push(`Como a CBS entra na base do ${t} e o ${t} sai da base da CBS, as duas bases foram resolvidas juntas (${a.iteracoes} aproximações).`);
  return `<h3>${t} × CBS/IBS</h3>
    <div class="resumo">
      <div class="indicador"><b>${moeda(comp.baseCibs)}</b><span>base da CBS/IBS (sem ${t})</span></div>
      <div class="indicador"><b>${moeda(a.base)}</b><span>base do ${t} (${naBase})</span></div>
      <div class="indicador"><b>${moeda(a.valor)}</b><span>${t} ${pct(a.aliquota)}</span></div>
      <div class="indicador"><b>${moeda(comp.totalDocumento)}</b><span>total: preço com ${t} + CBS/IBS por fora</span></div>
    </div>
    <ol class="memoria">${passos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>`;
}

function executarCalculo() {
  $('c-erro').hidden = true;
  const cc = cclassDoCampo();
  const entrada = {
    cClassTrib: cc, valor: $('c-valor').value,
    aliquotas: { CBS: $('c-cbs').value, IBSUF: $('c-ibsuf').value, IBSMun: $('c-ibsmun').value },
    pRedutorCompraGov: $('c-gov').value || 0,
  };
  try {
    const opcoes = $('c-atual-usar').value === 'sim' && base.data < '2033-01-01' ? {
      tributo: tributoAtual(), aliquota: $('c-atual-aliq').value || 0,
      valorInclui: $('c-atual-inclui').value === 'sim', naBase: $('c-atual-base').value,
    } : null;
    const comp = calcularComTributoAtual(base, entrada, opcoes);
    const r = comp.resultado;
    const cheioComp = r.destaca && r.classificacao.cClassTrib !== '000001' && TRIBUTOS.some((t) => r.tributos[t].reducao)
      ? calcularComTributoAtual(base, { ...entrada, cClassTrib: '000001', pRedutorCompraGov: 0 }, opcoes) : null;
    const cheio = cheioComp?.resultado;
    const c = r.classificacao;
    const linhas = TRIBUTOS.map((t) => {
      const x = r.tributos[t];
      return `<tr><td>${NOME_TRIBUTO[t]}</td><td>${moeda(x.baseCalculo)}</td><td>${pct(x.aliquota, 4)}</td><td>${pct(x.reducao)}</td>
        <td>${pct(x.aliquotaEfetiva, 4)}</td><td>${moeda(x.calculado)}</td><td>${x.diferimento != null ? moeda(x.diferimento) : '—'}</td>
        <td><b>${r.destaca ? moeda(x.devido) : '—'}</b></td></tr>`;
    }).join('');
    $('c-resultado').innerHTML = `
      <h2>Resultado</h2>
      <div class="resumo">
        <div class="indicador"><b>${moeda(r.total)}</b><span>CBS + IBS devidos</span></div>
        <div class="indicador"><b>${r.destaca ? moeda(r.tributos.CBS.devido) : '—'}</b><span>CBS</span></div>
        <div class="indicador"><b>${r.destaca ? moeda(r.tributos.IBSUF.devido + r.tributos.IBSMun.devido) : '—'}</b><span>IBS (UF + município)</span></div>
        ${cheio ? `<div class="indicador"><b>${moeda(cheio.total - r.total)}</b><span>economia frente à tributação integral (${moeda(cheio.total)})</span></div>` : ''}
      </div>
      ${blocoAtual(comp)}
      ${conferirEnquadramento(c.cClassTrib, $('c-tipo').value, $('c-codigo').value)}
      ${r.destaca ? '' : '<p class="alerta">Este CST não destaca IBS/CBS no documento fiscal: valores zerados.</p>'}
      <div class="rolagem"><table><thead><tr><th>Tributo</th><th>Base</th><th>Alíquota</th><th>Redução</th><th>Alíq. efetiva</th><th>Calculado</th><th>Diferimento</th><th>Devido</th></tr></thead><tbody>${linhas}</tbody></table></div>
      <h3>Enquadramento</h3>
      <ul>
        <li><b>cClassTrib ${esc(c.cClassTrib)}</b> — ${esc(c.descricao)}</li>
        <li><b>CST ${esc(c.cst)}</b> — ${esc(c.cstDescricao)}</li>
        <li><b>Tratamento:</b> ${esc(r.tratamento.d)} · tipo de alíquota: ${esc(c.tipoAliquota)} · aplica-se a: ${esc(c.nomenclatura)}</li>
        <li><b>Crédito para o adquirente:</b> CBS ${c.creditoCbs ? 'sim' : 'não'} · IBS ${c.creditoIbs ? 'sim' : 'não'}</li>
        <li><b>Fundamentação:</b> ${esc(c.fundamentacao?.curto || 'LC 214/2025')}${c.fundamentacao?.texto ? `<details><summary>texto legal</summary><p class="legal">${esc(c.fundamentacao.texto.replace(/\\n/g, '\n'))}</p></details>` : ''}</li>
      </ul>
      <h3>Memória de cálculo</h3>
      <ol class="memoria">${r.memoria.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>`;
    $('c-resultado').hidden = false;
  } catch (e) {
    $('c-resultado').hidden = true;
    $('c-erro').textContent = e.message;
    $('c-erro').hidden = false;
  }
}
$('form-calc').addEventListener('submit', (e) => { e.preventDefault(); executarCalculo(); });

// ---------- 3. reduções ----------
let filtroReducao = 'material';
for (const b of document.querySelectorAll('#r-filtro button')) {
  b.addEventListener('click', () => {
    filtroReducao = b.dataset.f;
    for (const x of document.querySelectorAll('#r-filtro button')) x.classList.toggle('ativa', x === b);
    montarReducoes();
  });
}

function montarReducoes() {
  const busca = $('r-busca').value.trim().toLowerCase();
  const buscaDig = soDigitos(busca);
  const fp = $('r-pct').value;
  const todas = relacaoReducoes(base);
  const linhas = todas.filter((l) => (!filtroReducao || l[filtroReducao]) && (!fp || l.maior === Number(fp)))
    .filter((l) => {
      if (!busca) return true;
      const c = l.classificacao;
      if (`${c.cClassTrib} ${c.descricao} ${c.fundamentacao?.curto || ''}`.toLowerCase().includes(busca)) return true;
      if (buscaDig.length >= 2 && (l.ncm.some((v) => buscaDig.startsWith(v.prefixo) || v.prefixo.startsWith(buscaDig))
        || l.nbs.some((v) => buscaDig.startsWith(v.prefixo) || v.prefixo.startsWith(buscaDig))
        || l.lc.some((x) => x.nbs.startsWith(buscaDig) || x.lc === normalizarLc(busca)))) return true;
      return [...l.ncm, ...l.nbs].some((v) => (v.texto || '').toLowerCase().includes(busca));
    });
  $('r-resumo').textContent = `${linhas.length} de ${todas.length} classificações com redução em ${new Date(`${base.data}T12:00`).toLocaleDateString('pt-BR')}.`;
  $('r-lista').innerHTML = linhas.map((l) => {
    const c = l.classificacao;
    const red = TRIBUTOS.map((t) => l.reducoes[t]);
    const redTxt = red.every((v) => v === red[0]) ? pct(red[0]) : `CBS ${pct(red[0])} · IBS ${pct(red[1])}`;
    const aplica = [l.material && 'Material', l.servico && 'Serviço'].filter(Boolean).join(' e ');
    const det = [];
    if (l.ncm.length) {
      det.push(`<h4>NCM (${l.ncm.length})</h4><table><thead><tr><th>NCM</th><th>Descrição NCM</th><th>Anexo / item</th></tr></thead><tbody>${
        l.ncm.map((v) => `<tr><td>${esc(formatarNcm(v.prefixo))}</td><td>${esc(base.descricaoNcm(v.prefixo) || '')}</td><td>${v.anexo ? `${esc(v.anexo)}, item ${esc(v.item)}: ` : ''}${esc(v.texto || '')}${
          v.excecoes.length ? `<br><small>Exceto: ${esc(v.excecoes.map((x) => formatarNcm(x.codigo)).join(', '))}</small>` : ''}</td></tr>`).join('')}</tbody></table>`);
    }
    if (l.nbs.length) {
      det.push(`<h4>NBS (${l.nbs.length})</h4><table><thead><tr><th>NBS</th><th>Descrição</th><th>Anexo / item</th></tr></thead><tbody>${
        l.nbs.map((v) => `<tr><td>${esc(formatarNbs(v.prefixo))}</td><td>${esc(base.descricaoNbs(v.prefixo) || '')}</td><td>${v.anexo ? `${esc(v.anexo)}, item ${esc(v.item)}: ` : ''}${esc(v.texto || '')}</td></tr>`).join('')}</tbody></table>`);
    }
    if (l.lc.length) {
      const porLc = new Map();
      for (const x of l.lc) { if (!porLc.has(x.lc)) porLc.set(x.lc, []); porLc.get(x.lc).push(x.nbs); }
      det.push(`<h4>Itens da LC 116 correlacionados (${porLc.size})</h4><table><thead><tr><th>Item LC 116</th><th>Descrição</th><th>NBS</th></tr></thead><tbody>${
        [...porLc].map(([lc, n]) => `<tr><td>${esc(lc)}</td><td>${esc(dados.lc116[lc] || '')}</td><td>${n.map((x) => esc(formatarNbs(x))).join(', ')}</td></tr>`).join('')}</tbody></table>`);
    }
    if (!det.length) det.push('<p class="dica">Não há lista de códigos: vale pela condição descrita (tipo de operação, adquirente ou local).</p>');
    return `<details class="reducao"><summary>
      <span class="cc">${esc(c.cClassTrib)}</span>
      <span class="desc">${esc(c.descricao)}<small>CST ${esc(c.cst)} · ${esc(c.fundamentacao?.curto || '')} · ${aplica}</small></span>
      <span class="pct">${redTxt}</span></summary>
      <div class="det"><button class="calc" data-cc="${esc(c.cClassTrib)}" data-tipo="${l.material ? 'material' : 'servico'}">Calcular com este cClassTrib</button>${det.join('')}</div></details>`;
  }).join('');
}
$('r-busca').addEventListener('input', montarReducoes);
$('r-pct').addEventListener('change', montarReducoes);

// ---------- data ----------
function trocarData() {
  base = criarBase(dados, $('data').value || '2027-01-01');
  preencherListaCclass();
  atualizarAliquotas();
  montarReducoes();
  if (tipoAtual === 'material') mostrarMaterial();
  if (tipoAtual === 'servico') mostrarServico();
  if (tipoAtual === 'naoonerosa') mostrarNaoOnerosa();
  if (!$('c-resultado').hidden) executarCalculo();
}
$('data').addEventListener('change', trocarData);
$('c-cclass').value = '000001';
trocarData();

async function buscarBaseOnline() {
  try {
    const resp = await fetch(URL_DADOS, { cache: 'no-cache' });
    if (!resp.ok) return;
    const novos = await resp.json();
    if (!novos?.versaoBase || !Array.isArray(novos.classificacoes) || !novos.tratamentos) return;
    origemBase = 'online';
    const mudou = novos.versaoBase !== dados.versaoBase;
    dados = novos;
    if (mudou) {
      $('lista-lc').innerHTML = Object.entries(dados.lc116).filter(([k]) => k.includes('.'))
        .map(([k, v]) => `<option value="${esc(k)}">${esc(v.slice(0, 90))}</option>`).join('');
      trocarData();
    }
    mostrarVersao();
  } catch { /* sem acesso: segue com a base embutida */ }
}
buscarBaseOnline();

// ---------- baixar o app (página publicada no Claude) ----------
const recursoDownloads = typeof window.claude?.use === 'function'
  ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
recursoDownloads.then((d) => { if (d) $('baixar-app').hidden = false; });
$('baixar-app').addEventListener('click', async () => {
  const erro = $('erro-app');
  erro.hidden = true;
  try {
    const downloads = await recursoDownloads;
    const resp = await fetch('./index.html');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    await downloads.save({ filename: 'Calculadora_Assistida_CBS_IBS.html', data: await resp.blob() });
  } catch (e) {
    if (e?.code === 'declined') return;
    erro.textContent = `Não foi possível baixar o aplicativo aqui (${e?.code || e?.message}).`;
    erro.hidden = false;
  }
});
