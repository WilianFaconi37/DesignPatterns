// Motor da calculadora assistida: reproduz, no navegador, a conta da calculadora oficial
// (ReceitaFederal/calculadora-rtc-regime-regular, CalculoCbsIbsService) com as mesmas tabelas e fórmulas.
// Política numérica igual à oficial: conta exata; base e valores arredondados a 2 casas e alíquotas
// a 4 casas (em pontos percentuais), sempre "meio para o par" (HALF_EVEN).

// ---------- Decimal exato (BigInt com escala fixa) ----------
const ESCALA = 30n;
const UM = 10n ** ESCALA;

function dec(v) {
  if (typeof v === 'bigint') return v;
  if (v == null || v === '') return 0n;
  let s = typeof v === 'number' ? numeroParaTexto(v) : String(v).trim().replace(',', '.');
  const neg = s.startsWith('-');
  if (neg || s.startsWith('+')) s = s.slice(1);
  const [int, frac = ''] = s.split('.');
  if (!/^\d*$/.test(int) || !/^\d*$/.test(frac)) throw new Error(`Número inválido: ${v}`);
  const f = (frac + '0'.repeat(Number(ESCALA))).slice(0, Number(ESCALA));
  const n = BigInt(int || '0') * UM + BigInt(f || '0');
  return neg ? -n : n;
}

function numeroParaTexto(n) {
  // evita notação científica (ex.: 1e-7)
  return Number.isInteger(n) ? String(n) : n.toFixed(20).replace(/0+$/, '');
}

function dividirArredondando(a, b) {
  // a / b com arredondamento HALF_EVEN para inteiro
  const neg = (a < 0n) !== (b < 0n);
  const A = a < 0n ? -a : a;
  const B = b < 0n ? -b : b;
  let q = A / B;
  const r = A % B;
  if (r * 2n > B || (r * 2n === B && q % 2n === 1n)) q += 1n;
  return neg ? -q : q;
}

const soma = (a, b) => a + b;
const sub = (a, b) => a - b;
const mult = (a, b) => dividirArredondando(a * b, UM);
const div = (a, b) => {
  if (b === 0n) throw new Error('Divisão por zero na fórmula');
  return dividirArredondando(a * UM, b);
};

export function arredondar(d, casas) {
  const fator = 10n ** (ESCALA - BigInt(casas));
  return dividirArredondando(d, fator) * fator;
}

export function paraNumero(d) {
  return d == null ? null : Number(paraTexto(d, Number(ESCALA)));
}

export function paraTexto(d, casas = 2) {
  const r = arredondar(d, casas);
  const neg = r < 0n;
  const abs = neg ? -r : r;
  const int = abs / UM;
  let frac = String(abs % UM).padStart(Number(ESCALA), '0').slice(0, casas);
  return `${neg ? '-' : ''}${int}${casas ? `.${frac}` : ''}`;
}

// ---------- Avaliador das fórmulas da base oficial (+ - * / parênteses, variáveis) ----------
export function avaliar(expr, vars) {
  const tokens = String(expr).match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|[-+*/()]/g) || [];
  let i = 0;
  const ver = () => tokens[i];
  const prox = () => tokens[i++];
  function primario() {
    const t = prox();
    if (t === '(') { const v = expressao(); if (prox() !== ')') throw new Error(`Fórmula inválida: ${expr}`); return v; }
    if (t === '-') return -primario();
    if (t === '+') return primario();
    if (/^\d/.test(t ?? '')) return dec(t);
    if (/^[A-Za-z_]/.test(t ?? '')) {
      if (!(t in vars)) throw new Error(`Variável desconhecida na fórmula: ${t}`);
      return vars[t] ?? 0n; // como na oficial: variável sem valor vale zero
    }
    throw new Error(`Fórmula inválida: ${expr}`);
  }
  function termo() {
    let v = primario();
    while (ver() === '*' || ver() === '/') v = prox() === '*' ? mult(v, primario()) : div(v, primario());
    return v;
  }
  function expressao() {
    let v = termo();
    while (ver() === '+' || ver() === '-') v = prox() === '+' ? soma(v, termo()) : sub(v, termo());
    return v;
  }
  const v = expressao();
  if (i < tokens.length) throw new Error(`Fórmula inválida: ${expr}`);
  return v;
}

// ---------- Base de dados ----------
const vigente = (o, data) => o.inicio <= data && (!o.fim || o.fim >= data);
export const TRIBUTOS = ['CBS', 'IBSUF', 'IBSMun'];
export const NOME_TRIBUTO = { CBS: 'CBS', IBSUF: 'IBS estadual', IBSMun: 'IBS municipal' };
const SO_IMPOSTO_SELETIVO = 'Alíquotas Combinadas (Ad Valorem e Ad Rem)';

const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

export function criarBase(dados, data) {
  const classificacoes = dados.classificacoes.filter((c) => c.tipoAliquota !== SO_IMPOSTO_SELETIVO && vigente(c, data));
  const porCodigo = new Map();
  for (const c of classificacoes) {
    // códigos com mais de um registro vigente: fica o que tem redução (como a oficial no cálculo)
    const atual = porCodigo.get(c.cClassTrib);
    const red = (x) => Math.max(0, ...x.reducoes.filter((r) => vigente(r, data)).map((r) => r.percentual));
    if (!atual || red(c) > red(atual)) porCodigo.set(c.cClassTrib, c);
  }
  const vincNcm = dados.vinculosNcm.filter((v) => vigente(v, data));
  const vincNbs = dados.vinculosNbs.filter((v) => vigente(v, data));
  const lcNbs = dados.lcNbs.filter((v) => vigente(v, data));

  function reducao(c, tributo) {
    const r = c.reducoes.find((x) => x.tributo === tributo && vigente(x, data));
    return r ? r.percentual : 0;
  }
  function tratamento(c) {
    const t = c.tratamentos.find((x) => vigente(x, data)) || c.tratamentos[0];
    return t ? { id: t.id, ...dados.tratamentos[t.id] } : null;
  }
  function casarVinculos(lista, codigo) {
    const cd = soDigitos(codigo);
    if (!cd) return [];
    return lista.filter((v) => cd.startsWith(v.prefixo)
      && !v.excecoes.some((e) => vigente(e, data) && cd.startsWith(e.codigo)));
  }

  return {
    data, dados, classificacoes, porCodigo, vincNcm, vincNbs, lcNbs, reducao, tratamento,
    classificacao: (cc) => porCodigo.get(cc),
    descricaoNcm(ncm) {
      const cd = soDigitos(ncm);
      for (let n = cd.length; n >= 2; n--) if (dados.ncm[cd.slice(0, n)]) return dados.ncm[cd.slice(0, n)];
      return null;
    },
    descricaoNbs(nbs) {
      const cd = soDigitos(nbs);
      for (let n = cd.length; n >= 3; n--) if (dados.nbs[cd.slice(0, n)]) return dados.nbs[cd.slice(0, n)];
      return null;
    },
    descricaoLc: (lc) => dados.lc116[normalizarLc(lc)] || null,
    vinculosDoNcm: (ncm) => casarVinculos(vincNcm, ncm),
    vinculosDoNbs: (nbs) => casarVinculos(vincNbs, nbs),
    nbsDoItemLc: (lc) => lcNbs.filter((x) => x.lc === normalizarLc(lc)),
    itensLcDoNbs: (nbs) => lcNbs.filter((x) => x.nbs === soDigitos(nbs)),
  };
}

export function normalizarLc(lc) {
  // "7.02", "702", "07.02" -> "7.02"
  const s = String(lc ?? '').trim().replace(',', '.');
  const m = s.match(/^0*(\d{1,2})[.\s-]?(\d{2})?$/);
  if (!m) return s;
  return m[2] ? `${Number(m[1])}.${m[2]}` : String(Number(m[1]));
}

// ---------- Cálculo ----------
// entrada: { cClassTrib, valor, aliquotas: {CBS, IBSUF, IBSMun} em %, pRedutorCompraGov (%) }
export function calcular(base, entrada) {
  const c = base.classificacao(entrada.cClassTrib);
  if (!c) throw new Error(`cClassTrib ${entrada.cClassTrib} não existe ou não está vigente em ${base.data}.`);
  const t = base.tratamento(c);
  if (!t) throw new Error(`cClassTrib ${c.cClassTrib} sem tratamento tributário na base oficial.`);
  if (t.possuiAjuste) {
    throw new Error(`O tratamento "${t.d}" (cClassTrib ${c.cClassTrib}) depende de ajustes que a calculadora oficial ainda não implementa.`);
  }
  if (t.monofasia) {
    throw new Error(`O cClassTrib ${c.cClassTrib} é de monofasia (combustíveis): cálculo por quantidade, ainda não liberado na calculadora oficial.`);
  }
  const valor = dec(entrada.valor);
  const pRedGov = dec(entrada.pRedutorCompraGov || 0);
  const pub = (fracao) => arredondar(fracao * 100n, 4) / 100n; // alíquota publicada: 4 casas em pontos percentuais
  const usaAliquota = (e) => /\baliquota\b/.test(e || '');

  const tributos = {};
  for (const tb of TRIBUTOS) {
    const informada = entrada.aliquotas?.[tb];
    const temInformada = informada !== '' && informada != null;
    let aliquotaNominal;
    let dividida = true;
    if (temInformada) aliquotaNominal = dec(informada) / 100n;
    else if (c.tipoAliquota === 'Sem alíquota') { aliquotaNominal = 0n; dividida = false; }
    else throw new Error(`Informe a alíquota nominal de ${NOME_TRIBUTO[tb]}.`);

    const pRed = t.possuiReducao ? dec(base.reducao(c, tb)) / 100n : 0n;
    const vars = {
      aliquota: aliquotaNominal, percentualReducao: pRed, pRedutorCompraGov: pRedGov,
      baseCalculoInformada: valor, impostoSeletivoInformado: 0n, impostoSeletivoCalculado: 0n, quantidade: 0n,
    };
    let aliquota = temInformada && !usaAliquota(t.aliquota) ? aliquotaNominal
      : (t.aliquota ? avaliar(t.aliquota, vars) : aliquotaNominal);
    if (dividida) aliquota = pub(aliquota);
    vars.aliquota = aliquota;
    let efetiva = t.aliquotaEfetiva ? avaliar(t.aliquotaEfetiva, vars) : aliquota;
    if (dividida && t.aliquotaEfetiva) efetiva = pub(efetiva);
    vars.aliquotaEfetiva = efetiva;
    let bc = arredondar(avaliar(t.baseCalculo, vars), 2);
    if (bc < 0n) bc = 0n;
    vars.baseCalculo = bc;
    const calcExato = avaliar(t.tributoCalculado, vars);
    const calculado = arredondar(calcExato, 2);
    vars.tributoCalculado = calculado;
    let devido = t.tributoDevido ? arredondar(avaliar(t.tributoDevido, vars), 2) : calculado;
    let pDif = null;
    let vDif = null;
    if (t.percentualDiferimento && t.valorDiferimento) {
      pDif = pub(avaliar(t.percentualDiferimento, vars));
      vDif = arredondar(avaliar(t.valorDiferimento, { ...vars, percentualDiferimento: pDif, tributoCalculado: calcExato }), 2);
      devido = calculado - vDif;
      if (devido < 0n) devido = 0n;
    }
    tributos[tb] = {
      aliquota: paraNumero(aliquota * 100n), reducao: paraNumero(pRed * 100n), aliquotaEfetiva: paraNumero(efetiva * 100n),
      baseCalculo: paraNumero(bc), calculado: paraNumero(calculado), diferimento: vDif == null ? null : paraNumero(vDif),
      percentualDiferimento: pDif == null ? null : paraNumero(pDif * 100n), devido: paraNumero(devido),
    };
  }
  const destaca = c.grupoIbsCbs;
  const total = destaca ? TRIBUTOS.reduce((s, tb) => s + tributos[tb].devido, 0) : 0;
  return {
    classificacao: c, tratamento: t, tributos, destaca, total: Math.round(total * 100) / 100,
    memoria: memoria(c, t, tributos, entrada),
  };
}

function memoria(c, t, tributos, entrada) {
  const fmt = (n, casas = 2) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const linhas = [
    `cClassTrib ${c.cClassTrib} · CST ${c.cst} (${c.cstDescricao}) · ${c.fundamentacao?.curto || 'LC 214/2025'}`,
    `Tratamento: ${t.d}. Tipo de alíquota: ${c.tipoAliquota}.`,
  ];
  if (!c.grupoIbsCbs) {
    linhas.push('Este CST não leva o grupo de IBS/CBS ao documento: não há valor de IBS/CBS a destacar.');
    return linhas;
  }
  for (const tb of TRIBUTOS) {
    const r = tributos[tb];
    const partes = [`${NOME_TRIBUTO[tb]}: base R$ ${fmt(r.baseCalculo)} × ${fmt(r.aliquota, 4)}%`];
    if (r.reducao) partes.push(`× (1 − ${fmt(r.reducao)}% de redução) = alíquota efetiva ${fmt(r.aliquotaEfetiva, 4)}%`);
    if (Number(entrada.pRedutorCompraGov)) partes.push(`× (1 − ${fmt(entrada.pRedutorCompraGov, 4)}% redutor compra governamental)`);
    partes.push(`→ R$ ${fmt(r.calculado)}`);
    if (r.diferimento != null) partes.push(`− diferimento ${fmt(r.percentualDiferimento)}% (R$ ${fmt(r.diferimento)}) = devido R$ ${fmt(r.devido)}`);
    linhas.push(partes.join(' '));
  }
  return linhas;
}

// ---------- Identificação ----------
// Classificações que valem para qualquer NCM/NBS conforme a operação (não dependem de lista de códigos).
export function classificacoesGerais(base, tipo) {
  const ligadas = new Set([...base.dados.vinculosNcm, ...base.dados.vinculosNbs].map((v) => v.cClassTrib));
  const aceita = tipo === 'material' ? ['NCM', 'NBS ou NCM'] : ['NBS', 'NBS ou NCM'];
  return [...base.porCodigo.values()].filter((c) => aceita.includes(c.nomenclatura) && !ligadas.has(c.cClassTrib));
}

export function maiorReducao(base, c) {
  return Math.max(...TRIBUTOS.map((tb) => base.reducao(c, tb)));
}

export function identificarMaterial(base, ncm) {
  const vinc = base.vinculosDoNcm(ncm);
  return {
    descricao: base.descricaoNcm(ncm),
    especificas: agrupar(base, vinc.map((v) => ({ cClassTrib: v.cClassTrib, anexo: v.anexo, item: v.item, texto: v.texto, origem: `NCM ${v.prefixo}` }))),
  };
}

export function identificarServico(base, { nbs, lc }) {
  const achados = [];
  let nbsLista = [];
  if (lc) {
    const vistos = new Set();
    nbsLista = base.nbsDoItemLc(lc).filter((x) => !vistos.has(`${x.nbs}|${x.cClassTrib}`) && vistos.add(`${x.nbs}|${x.cClassTrib}`))
      .map((x) => ({ nbs: x.nbs, cClassTrib: x.cClassTrib, descricao: base.dados.nbs[x.nbs] || '' }));
    for (const x of nbsLista) {
      achados.push({ cClassTrib: x.cClassTrib, origem: `LC 116 item ${normalizarLc(lc)} → NBS ${formatarNbs(x.nbs)}` });
      for (const v of base.vinculosDoNbs(x.nbs)) achados.push({ cClassTrib: v.cClassTrib, anexo: v.anexo, item: v.item, texto: v.texto, origem: `NBS ${formatarNbs(x.nbs)}` });
    }
  }
  if (nbs) {
    for (const x of base.itensLcDoNbs(nbs)) achados.push({ cClassTrib: x.cClassTrib, origem: `NBS ${formatarNbs(nbs)} (item LC 116 ${x.lc})` });
    for (const v of base.vinculosDoNbs(nbs)) achados.push({ cClassTrib: v.cClassTrib, anexo: v.anexo, item: v.item, texto: v.texto, origem: `NBS ${formatarNbs(v.prefixo)}` });
  }
  return {
    descricaoNbs: nbs ? base.descricaoNbs(nbs) : null,
    descricaoLc: lc ? base.descricaoLc(lc) : null,
    nbsLista,
    especificas: agrupar(base, achados),
  };
}

function agrupar(base, achados) {
  const mapa = new Map();
  for (const a of achados) {
    const c = base.classificacao(a.cClassTrib);
    if (!c) continue;
    if (!mapa.has(a.cClassTrib)) mapa.set(a.cClassTrib, { classificacao: c, reducao: maiorReducao(base, c), itens: [], origens: new Set() });
    const g = mapa.get(a.cClassTrib);
    g.origens.add(a.origem);
    if (a.texto && !g.itens.some((i) => i.texto === a.texto)) g.itens.push({ anexo: a.anexo, item: a.item, texto: a.texto });
  }
  return [...mapa.values()].map((g) => ({ ...g, origens: [...g.origens] })).sort((a, b) => b.reducao - a.reducao);
}

export function formatarNbs(nbs) {
  const d = soDigitos(nbs);
  if (d.length === 9) return `${d[0]}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7)}`;
  return d;
}

export function formatarNcm(ncm) {
  const d = soDigitos(ncm);
  if (d.length === 8) return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}`;
  if (d.length > 4) return `${d.slice(0, 4)}.${d.slice(4)}`;
  return d;
}

// ---------- Relação de reduções ----------
export function relacaoReducoes(base) {
  const ncm = new Map();
  const nbs = new Map();
  for (const v of base.vincNcm) { if (!ncm.has(v.cClassTrib)) ncm.set(v.cClassTrib, []); ncm.get(v.cClassTrib).push(v); }
  for (const v of base.vincNbs) { if (!nbs.has(v.cClassTrib)) nbs.set(v.cClassTrib, []); nbs.get(v.cClassTrib).push(v); }
  const lc = new Map();
  for (const x of base.lcNbs) {
    if (x.cClassTrib === '000001') continue;
    if (!lc.has(x.cClassTrib)) lc.set(x.cClassTrib, []);
    lc.get(x.cClassTrib).push(x);
  }
  const linhas = [];
  for (const c of base.porCodigo.values()) {
    const red = Object.fromEntries(TRIBUTOS.map((tb) => [tb, base.reducao(c, tb)]));
    const maior = Math.max(...Object.values(red));
    if (maior <= 0) continue;
    const material = ['NCM', 'NBS ou NCM'].includes(c.nomenclatura);
    const servico = ['NBS', 'NBS ou NCM'].includes(c.nomenclatura);
    linhas.push({
      classificacao: c, reducoes: red, maior, material, servico,
      ncm: ncm.get(c.cClassTrib) || [], nbs: nbs.get(c.cClassTrib) || [], lc: lc.get(c.cClassTrib) || [],
    });
  }
  return linhas.sort((a, b) => b.maior - a.maior || a.classificacao.cClassTrib.localeCompare(b.classificacao.cClassTrib));
}

// Alíquotas padrão a partir de 2027 (parametrizáveis na tela): CBS 11,2%, IBS UF 0,05%, IBS Mun 0,05%.
export const PARAMETROS_PADRAO = Object.freeze({ CBS: 11.2, IBSUF: 0.05, IBSMun: 0.05 });

export function aliquotasPadrao(dados, data, cClassTrib, parametros = PARAMETROS_PADRAO) {
  // Classificações de alíquota fixa (ex.: 221001) têm alíquota própria na base oficial.
  const fixa = Object.fromEntries(dados.aliquotasFixas.filter((a) => a.cClassTrib === cClassTrib && vigente(a, data)).map((a) => [a.tributo, a.valor]));
  if (Object.keys(fixa).length) return { CBS: fixa.CBS ?? 0, IBSUF: fixa.IBSUF ?? 0, IBSMun: fixa.IBSMun ?? 0, origem: 'fixa' };
  // 2026: alíquotas de teste da base oficial (CBS 0,9% e IBS 0,1%).
  const ref = Object.fromEntries(dados.aliquotasReferencia.filter((a) => vigente(a, data)).map((a) => [a.tributo, a.valor]));
  if (Object.keys(ref).length) return { CBS: ref.CBS ?? 0, IBSUF: ref.IBSUF ?? 0, IBSMun: ref.IBSMun ?? 0, origem: 'base oficial' };
  return { CBS: parametros.CBS, IBSUF: parametros.IBSUF, IBSMun: parametros.IBSMun, origem: 'parametro' };
}

// ---------- ICMS / ISS (regime atual, até 2032) ----------
// Pela LC 214/2025 (e pelo serviço oficial de base de cálculo), ICMS e ISS NÃO integram a base da CBS/IBS:
//   base CBS/IBS = valor da operação − ICMS/ISS.
// Já a base do ICMS/ISS pode ou não incluir a CBS (e o IBS), conforme a posição do Estado/Município:
//   base ICMS = valor do produto + ICMS (por dentro) [+ CBS] [+ IBS].
// Quando a CBS entra na base do ICMS e o valor informado já tem o ICMS embutido, uma conta depende da
// outra (o ICMS sai da base da CBS e a CBS entra na base do ICMS): resolve-se por aproximações sucessivas
// até base, ICMS e CBS fecharem ao centavo.
//
// opcoes: { tributo: 'ICMS'|'ISS', aliquota: %, valorInclui: true (preço com ICMS/ISS embutido) | false
//           (valor do produto/serviço sem ICMS/ISS), naBase: 'nao' | 'cbs' | 'cbsibs' }
export function calcularComTributoAtual(base, entrada, opcoes) {
  if (!opcoes?.tributo) {
    const r = calcular(base, entrada);
    return { resultado: r, atual: null, totalDocumento: somar(paraNumero(dec(entrada.valor)), r.total) };
  }
  if (base.data >= '2033-01-01') throw new Error(`${opcoes.tributo} é extinto a partir de 2033: desmarque o ${opcoes.tributo}.`);
  const a = dec(opcoes.aliquota || 0) / 100n;
  if (a < 0n || a >= UM) throw new Error(`Alíquota de ${opcoes.tributo} inválida.`);
  const V = dec(entrada.valor);
  const somaNaBase = (r) => {
    if (!r.destaca || opcoes.naBase === 'nao') return 0n;
    const cbs = dec(r.tributos.CBS.devido);
    return opcoes.naBase === 'cbs' ? cbs : cbs + dec(r.tributos.IBSUF.devido) + dec(r.tributos.IBSMun.devido);
  };
  const calc = (bc) => calcular(base, { ...entrada, valor: paraTexto(bc, 2) });

  let bcCibs; let baseAtual; let valorAtual; let r; let iteracoes = 1;
  if (opcoes.valorInclui) {
    // V já contém o ICMS/ISS. Base CBS = V − ICMS; base ICMS = V [+ CBS/IBS].
    // Se o arredondamento alternar entre dois centavos (sem ponto fixo exato), fica a base que fecha
    // valor = base CBS + ICMS, e o ICMS é recalculado sobre a CBS dessa base (diferença máxima de 1 centavo).
    bcCibs = arredondar(V - mult(a, V), 2);
    const vistas = new Set();
    for (;;) {
      r = calc(bcCibs);
      baseAtual = V + somaNaBase(r);
      valorAtual = arredondar(mult(a, baseAtual), 2);
      const nova = V - valorAtual;
      if (nova === bcCibs) break;
      vistas.add(bcCibs);
      if (vistas.has(nova) || iteracoes >= 50) {
        bcCibs = nova;
        r = calc(bcCibs);
        baseAtual = V + somaNaBase(r);
        valorAtual = V - bcCibs;
        break;
      }
      bcCibs = nova; iteracoes++;
    }
  } else {
    // V é o valor do produto/serviço sem ICMS/ISS: ele é a base da CBS; o ICMS é calculado por dentro.
    bcCibs = V;
    r = calc(bcCibs);
    baseAtual = arredondar(div(V + somaNaBase(r), UM - a), 2);
    valorAtual = arredondar(mult(a, baseAtual), 2);
  }
  const valorComAtual = opcoes.valorInclui ? V : V + valorAtual; // valor da operação com ICMS/ISS embutido
  return {
    resultado: r,
    atual: {
      tributo: opcoes.tributo, aliquota: paraNumero(a * 100n), base: paraNumero(baseAtual), valor: paraNumero(valorAtual),
      naBase: opcoes.naBase, valorInclui: !!opcoes.valorInclui, somadoNaBase: paraNumero(somaNaBase(r)), iteracoes,
    },
    baseCibs: paraNumero(bcCibs),
    valorOperacao: paraNumero(valorComAtual),
    totalDocumento: somar(paraNumero(valorComAtual), r.total), // valor com ICMS/ISS + CBS/IBS (cobrados por fora)
  };
}

const somar = (x, y) => Math.round((x + y) * 100) / 100;
