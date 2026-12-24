"""Recria o banco loja.db a partir de semente.json (estado exportado do ateliê).

Uso: python importar_semente.py
Não sobrescreve um loja.db já existente com dados — só importa se o banco estiver
vazio ou ausente. Para forçar, apague loja.db antes.
"""
import json
import os
import sqlite3
import sys

from dotenv import load_dotenv

BASE = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE, ".env"))

import db

SEMENTE = os.path.join(BASE, "semente.json")


def main() -> int:
    if not os.path.isfile(SEMENTE):
        print("semente.json não encontrado.")
        return 1

    if os.path.isfile(db.DB_PATH):
        with sqlite3.connect(db.DB_PATH) as c:
            n = c.execute("SELECT COUNT(*) FROM produtos").fetchone()[0]
        if n:
            print(f"loja.db já tem {n} produtos. Apague o arquivo para reimportar.")
            return 0

    db.inicializar()

    dados = json.load(open(SEMENTE, encoding="utf8"))
    ordem = ["usuarios", "categorias", "produtos", "produto_imagens", "avaliacoes",
             "favoritos", "enderecos", "pedidos", "campanhas", "config"]

    with sqlite3.connect(db.DB_PATH) as c:
        c.execute("PRAGMA foreign_keys = OFF")
        for tabela in ordem:
            linhas = dados.get(tabela) or []
            if not linhas:
                continue
            c.execute(f"DELETE FROM {tabela}")
            colunas = list(linhas[0].keys())
            marca = ", ".join("?" * len(colunas))
            c.executemany(
                f"INSERT INTO {tabela} ({', '.join(colunas)}) VALUES ({marca})",
                [tuple(l.get(col) for col in colunas) for l in linhas],
            )
        c.commit()

    with sqlite3.connect(db.DB_PATH) as c:
        n = c.execute("SELECT COUNT(*) FROM produtos").fetchone()[0]
        imgs = c.execute("SELECT COUNT(*) FROM produto_imagens").fetchone()[0]
    print(f"Importado: {n} produtos, {imgs} imagens.")
    print(f"Login do painel: admin@viasul.com.br (senha em .env)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
