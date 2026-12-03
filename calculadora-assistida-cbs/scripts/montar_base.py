"""Monta a base SQLite oficial (calculadora-pro.db) a partir dos scripts SQL do Flyway do repositório
ReceitaFederal/calculadora-rtc-regime-regular, sem Java/Maven: beforeMigrate, B0001 (baseline),
V0002..Vnnnn em ordem e afterMigrate — a mesma sequência que o Flyway executa num banco vazio.
Uso: python3 -I scripts/montar_base.py <pasta flyway/sql> <saida.db>"""
import os, re, sqlite3, sys

pasta, saida = sys.argv[1], sys.argv[2]
if os.path.exists(saida):
    os.remove(saida)
arquivos = {}
for raiz, _, nomes in os.walk(pasta):
    for n in nomes:
        arquivos[n] = os.path.join(raiz, n)
versao = lambda n: int(re.match(r"[BV](\d+)__", n).group(1))
baseline = sorted((n for n in arquivos if re.match(r"B\d+__.*\.sql$", n)), key=versao)[-1]
migracoes = sorted((n for n in arquivos if re.match(r"V\d+__.*\.sql$", n) and versao(n) > versao(baseline)), key=versao)
ordem = [n for n in ["beforeMigrate.sql"] if n in arquivos] + [baseline] + migracoes + [n for n in ["afterMigrate.sql"] if n in arquivos]
con = sqlite3.connect(saida, isolation_level=None)
con.execute("PRAGMA foreign_keys = ON")
for n in ordem:
    with open(arquivos[n], encoding="utf-8") as f:
        try:
            sql = f.read()
            # como o Flyway: cada migração V* roda numa transação (por isso "defer_foreign_keys" vale
            # até o COMMIT e "PRAGMA foreign_keys" dentro dela não tem efeito); os callbacks e o
            # baseline rodam fora de transação.
            # (com flyway.mixed=true, a migração que tem "PRAGMA foreign_keys" roda sem transação)
            sem_transacao = re.search(r"(?im)^\s*PRAGMA\s+foreign_keys\b", sql)
            con.executescript(f"BEGIN;\n{sql}\n;COMMIT;" if n.startswith("V") and not sem_transacao else sql)
        except sqlite3.Error as e:
            sys.exit(f"Falha em {n}: {e}")
con.commit()
con.close()
print(f"{len(ordem)} scripts aplicados; última migração {migracoes[-1] if migracoes else baseline}")
