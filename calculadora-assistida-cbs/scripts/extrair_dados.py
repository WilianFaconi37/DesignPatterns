"""Extrai da base SQLite da calculadora oficial (ReceitaFederal/calculadora-rtc-regime-regular) os dados
usados pela calculadora assistida: classificações (cClassTrib) com tratamento/fórmulas, reduções por tributo,
fundamentação, vínculos NCM e NBS, mapa LC 116 -> NBS -> cClassTrib e descrições de NCM, NBS e LC 116.
Uso: python3 scripts/extrair_dados.py <calculadora-pro.db> src/dados/receita.json"""
import json, sqlite3, sys

db, out = sys.argv[1], sys.argv[2]
c = sqlite3.connect(db)
q = lambda s, *a: c.execute(s, a).fetchall()

versao = q("select VRBD_VERSAO_BASE_DADO, VRBD_DESCRICAO from VERSAO_BASE_DADO order by VRBD_ID desc limit 1")[0]
trib = {r[0]: r[1] for r in q("select TBTO_ID, TBTO_SIGLA from TRIBUTO")}

cst = {}
for sid, cd, d, ini, fim, gibs, gred, gdif in q("""select SITR_ID, SITR_CD, SITR_DESCRICAO, SITR_INICIO_VIGENCIA, SITR_FIM_VIGENCIA,
        SITR_IND_GIBSCBS, SITR_IND_GRED, SITR_IND_GDIF from SITUACAO_TRIBUTARIA"""):
    cst[sid] = {"cd": cd, "d": d, "grupoIbsCbs": bool(gibs), "grupoReducao": bool(gred), "grupoDiferimento": bool(gdif)}

tratamentos = {}
for r in q("""select TRTR_ID, TRTR_DESCRICAO, TRTR_EXPRESSAO_ALIQUOTA, TRTR_EXPRESSAO_ALIQUOTA_EFETIVA, TRTR_EXPRESSAO_BASE_CALCULO,
        TRTR_EXPRESSAO_TRIBUTO_CALCULADO, TRTR_EXPRESSAO_TRIBUTO_DEVIDO, TRTR_EXPRESSAO_PERCENTUAL_DIFERIMENTO,
        TRTR_EXPRESSAO_VALOR_DIFERIMENTO, TRTR_IN_POSSUI_PERCENTUAL_REDUCAO, TRTR_IN_POSSUI_AJUSTE, TRTR_IN_POSSUI_MONOFASIA
        from TRATAMENTO_TRIBUTARIO"""):
    tratamentos[r[0]] = {"d": r[1], "aliquota": r[2], "aliquotaEfetiva": r[3], "baseCalculo": r[4], "tributoCalculado": r[5],
                         "tributoDevido": r[6], "percentualDiferimento": r[7], "valorDiferimento": r[8],
                         "possuiReducao": bool(r[9]), "possuiAjuste": bool(r[10]), "monofasia": bool(r[11])}

fund = {cid: {"curto": cu, "texto": tx} for cid, cu, tx in q("""select f.FDCL_CLTR_ID, l.FDLG_TEXTO_CURTO, l.FDLG_TEXTO
        from FUNDAMENTACAO_CLASSIFICACAO f join FUNDAMENTACAO_LEGAL l on l.FDLG_ID = f.FDCL_FDLG_ID""")}

classif, porId = [], {}
for r in q("""select CLTR_ID, CLTR_CD, CLTR_DESCRICAO, CLTR_SITR_ID, CLTR_TIPO_ALIQUOTA, CLTR_NOMENCLATURA, CLTR_ANEXO,
        CLTR_INICIO_VIGENCIA, CLTR_FIM_VIGENCIA, CLTR_IN_APROPRIACAO_CREDITOS_ADQUIRENTES_CBS,
        CLTR_IN_APROPRIACAO_CREDITOS_ADQUIRENTES_IBS, CLTR_MEMORIA_CALCULO from CLASSIFICACAO_TRIBUTARIA"""):
    s = cst[r[3]]
    item = {"cClassTrib": r[1], "descricao": r[2], "cst": s["cd"], "cstDescricao": s["d"], "grupoIbsCbs": s["grupoIbsCbs"],
            "grupoReducao": s["grupoReducao"], "tipoAliquota": r[4], "nomenclatura": r[5], "anexo": r[6], "inicio": r[7], "fim": r[8],
            "creditoCbs": bool(r[9]), "creditoIbs": bool(r[10]), "memoria": r[11], "fundamentacao": fund.get(r[0]),
            "reducoes": [], "tratamentos": []}
    classif.append(item); porId[r[0]] = item
for cid, tb, val, ini, fim in q("select PERE_CLTR_ID, PERE_TBTO_ID, PERE_VALOR, PERE_INICIO_VIGENCIA, PERE_FIM_VIGENCIA from PERCENTUAL_REDUCAO"):
    porId[cid]["reducoes"].append({"tributo": trib[tb], "percentual": val, "inicio": ini, "fim": fim})
for cid, tid, ini, fim in q("select TRCL_CLTR_ID, TRCL_TRTR_ID, TRCL_INICIO_VIGENCIA, TRCL_FIM_VIGENCIA from TRATAMENTO_CLASSIFICACAO"):
    porId[cid]["tratamentos"].append({"id": tid, "inicio": ini, "fim": fim})

def vinculos(tab, pre, codcol, exc_tab, exc_pre):
    exc = {}
    for cd, vid, ini, fim in q(f"select {exc_pre}_{codcol}_CD, {exc_pre}_{pre}_ID, {exc_pre}_INICIO_VIGENCIA, {exc_pre}_FIM_VIGENCIA from {exc_tab}"):
        exc.setdefault(vid, []).append({"codigo": cd, "inicio": ini, "fim": fim})
    res = []
    for vid, cd, cid, an, it, tx, ini, fim in q(f"""select a.{pre}_ID, a.{pre}_{codcol}_CD, a.{pre}_CLTR_ID, x.ANXO_NUMERO, x.ANXO_NUMERO_ITEM,
            x.ANXO_TEXTO_ITEM, a.{pre}_INICIO_VIGENCIA, a.{pre}_FIM_VIGENCIA from {tab} a left join ANEXO x on x.ANXO_ID = a.{pre}_ANXO_ID"""):
        res.append({"prefixo": cd, "cClassTrib": porId[cid]["cClassTrib"], "anexo": an, "item": it, "texto": tx,
                    "inicio": ini, "fim": fim, "excecoes": exc.get(vid, [])})
    return res

vinculosNcm = vinculos("NCM_APLICAVEL", "NCMA", "NCM", "EXCECAO_NCM_APLICAVEL", "ENCM")
vinculosNbs = vinculos("NBS_APLICAVEL", "NBSA", "NBS", "EXCECAO_NBS_APLICAVEL", "ENBS")

lcNbs = [{"lc": lc, "nbs": nbs, "cClassTrib": porId[cid]["cClassTrib"], "inicio": ini, "fim": fim}
         for lc, nbs, cid, ini, fim in q("""select CNIL_LSLC_CD, CNIL_NBS_CD, CNIL_CLTR_ID, CNIL_INICIO_VIGENCIA, CNIL_FIM_VIGENCIA
         from CLASSIF_NBS_INDOP_LC where CNIL_IN_PS_ONEROSA = 1 and CNIL_IN_ADQ_EXTERIOR = 0""")]

json.dump({"fonte": "ReceitaFederal/calculadora-rtc-regime-regular", "versaoBase": versao[0], "descricaoVersao": versao[1],
           "aliquotasReferencia": [{"tributo": trib[t], "valor": v, "inicio": i, "fim": f} for v, i, f, t in
                                   q("select ALRE_VALOR, ALRE_INICIO_VIGENCIA, ALRE_FIM_VIGENCIA, ALRE_TBTO_ID from ALIQUOTA_REFERENCIA")],
           "aliquotasFixas": [{"cClassTrib": porId[cid]["cClassTrib"], "tributo": trib[t], "valor": v, "inicio": i, "fim": f}
                              for cid, t, v, i, f in q("""select AADV_CLTR_ID, AADV_TBTO_ID, AADV_VALOR, AADV_INICIO_VIGENCIA, AADV_FIM_VIGENCIA
                              from ALIQUOTA_AD_VALOREM where AADV_CLTR_ID is not null and AADV_VALOR is not null and AADV_TBTO_ID <> 1""")],
           "tratamentos": tratamentos,
           "classificacoes": sorted(classif, key=lambda x: (x["cClassTrib"], x["inicio"])),
           "vinculosNcm": vinculosNcm, "vinculosNbs": vinculosNbs, "lcNbs": lcNbs,
           "ncm": {cd: d for cd, d in q("select NCM_CD, NCM_DESCRICAO from NCM")},
           "nbs": {cd: d for cd, d in q("select NBS_CD, NBS_DESCRICAO from NBS")},
           "lc116": {cd: d for cd, d in q("select LSLC_CD, LSLC_DESCRICAO from LISTA_SERVICOS_LC_116")}},
          open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print("classificacoes", len(classif), "ncm", len(vinculosNcm), "nbs", len(vinculosNbs), "lcNbs", len(lcNbs))
